import {
  App,
  MarkdownView,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  setIcon,
} from "obsidian";
import { spawn, ChildProcess } from "child_process";

// ─── Types ──────────────────────────────────────────────────────────────────

interface TTSSettings {
  voice: string;
  rate: number;
  highlightBg: string;
}

const DEFAULTS: TTSSettings = {
  voice: "",
  rate: 180,
  highlightBg: "rgba(255, 213, 0, 0.38)",
};

type PlayState = "stopped" | "playing" | "paused";

interface Chunk {
  span: HTMLElement;
  text: string;
}

// ─── Sentence Splitter ──────────────────────────────────────────────────────

const ABBREV = new Set([
  "Mr", "Mrs", "Ms", "Dr", "Prof", "Sr", "Jr", "Rev",
  "vs", "etc", "Inc", "Ltd", "Co", "Corp", "Dept",
  "Fig", "No", "Vol", "Ch", "e.g", "i.e", "ca",
  "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]);

function splitSentences(text: string): string[] {
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return [];

  const results: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "?" && ch !== "!") continue;
    if (ch === "." && text[i + 1] === "." && text[i + 2] === ".") { i += 2; continue; }
    if (ch === "." && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "")) continue;
    if (ch === ".") {
      const word = text.slice(0, i).split(/[\s(]/).pop() ?? "";
      if (ABBREV.has(word) || /^[A-Z]$/.test(word)) continue;
    }
    const trimmed = text.slice(i + 1).trimStart();
    if (trimmed.length === 0 || /^[A-Z"'([\u2018\u201C]/.test(trimmed)) {
      const s = text.slice(start, i + 1).trim();
      if (s.length > 1) results.push(s);
      start = i + 1;
    }
  }

  const tail = text.slice(start).trim();
  if (tail.length > 1) results.push(tail);
  return results.filter(s => s.length > 1);
}

// ─── Markdown Stripper ──────────────────────────────────────────────────────

function stripMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, "").replace(/`[^`]+`/g, "")
    .replace(/!\[.*?\]\(.*?\)/g, "").replace(/\[(.+?)\]\(.+?\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1")
    .replace(/__(.+?)__/g, "$1").replace(/_(.+?)_/g, "$1")
    .replace(/~~(.+?)~~/g, "$1").replace(/#{1,6}\s+/g, "")
    .replace(/>\s*/g, "").replace(/^[-*+]\s+/gm, "")
    .replace(/^\d+\.\s+/gm, "").replace(/\|/g, " ")
    .replace(/\s+/g, " ").trim();
}

// ─── DOM Helpers ────────────────────────────────────────────────────────────

const BLOCK_TAGS = "p, h1, h2, h3, h4, h5, h6, li, blockquote p, td, th";
const BLOCK_SELECTOR = BLOCK_TAGS.split(",")
  .map(t => `.markdown-preview-section ${t.trim()}`).join(", ");

const MARK_SELECTOR = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "li"]
  .map(t => `.markdown-reading-view ${t}`).join(", ");

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Scan `container` for unprocessed block elements, wrap their sentences into
 * <span class="tts-sentence"> elements, and append new Chunks to `chunks`.
 *
 * Blocks are marked with data-tts-done so re-calling this function is safe —
 * already-wrapped blocks are skipped automatically.
 *
 * Returns the same `chunks` array (mutated in place).
 */
function scanAndWrap(container: HTMLElement, chunks: Chunk[]): Chunk[] {
  const baseIdx = chunks.length;

  container.querySelectorAll<HTMLElement>(BLOCK_SELECTOR).forEach(block => {
    // Skip already-processed blocks
    if (block.dataset.ttsDone === "1") return;
    if (block.closest("pre, .frontmatter")) return;

    const raw = block.textContent?.trim() ?? "";
    if (raw.length < 3) return;

    const sentences = splitSentences(raw);
    if (sentences.length === 0) return;

    // Mark as processed BEFORE modifying innerHTML so re-scans are safe
    block.dataset.ttsDone = "1";

    if (sentences.length === 1) {
      const span = document.createElement("span");
      span.className = "tts-sentence";
      while (block.firstChild) span.appendChild(block.firstChild);
      block.appendChild(span);
      chunks.push({ span, text: raw });

    } else {
      block.dataset.ttsOrig = block.innerHTML;

      let remaining = raw;
      let html = "";
      for (const sentence of sentences) {
        const idx = remaining.indexOf(sentence);
        if (idx < 0) continue;
        if (idx > 0) html += escapeHtml(remaining.slice(0, idx));
        html += `<span class="tts-sentence">${escapeHtml(sentence)}</span>`;
        remaining = remaining.slice(idx + sentence.length);
      }
      html += escapeHtml(remaining);
      block.innerHTML = html;

      block.querySelectorAll<HTMLElement>(".tts-sentence").forEach(span => {
        chunks.push({ span, text: span.textContent ?? "" });
      });
    }
  });

  // Stamp newly added chunks with their global index
  for (let i = baseIdx; i < chunks.length; i++) {
    chunks[i].span.dataset.ttsIdx = String(i);
  }

  return chunks;
}

function unwrapSentences(container: HTMLElement) {
  // Restore multi-sentence blocks
  container.querySelectorAll<HTMLElement>("[data-tts-orig]").forEach(block => {
    block.innerHTML = block.dataset.ttsOrig!;
    delete block.dataset.ttsOrig;
  });
  // Unwrap single-sentence spans
  container.querySelectorAll<HTMLElement>(".tts-sentence").forEach(span => {
    const parent = span.parentElement;
    if (!parent) return;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    span.remove();
  });
  // Clear the "processed" flags so a fresh session can re-wrap
  container.querySelectorAll<HTMLElement>("[data-tts-done]").forEach(block => {
    delete block.dataset.ttsDone;
  });
}

function clearStartMarkers() {
  document.querySelectorAll(".tts-start-marker")
    .forEach(el => el.classList.remove("tts-start-marker"));
}

// ─── Speech Engine ──────────────────────────────────────────────────────────

class SpeechEngine {
  private proc: ChildProcess | null = null;
  private cancelled = false;

  speak(text: string, voice: string, rate: number): Promise<void> {
    this.cancelled = false;
    const clean = stripMarkdown(text);
    if (!clean) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const args: string[] = ["-r", String(rate)];
      if (voice) args.push("-v", voice);
      args.push(clean);

      this.proc = spawn("/usr/bin/say", args);

      this.proc.on("close", code => {
        this.proc = null;
        if (this.cancelled || code === 0) resolve();
        else reject(new Error(`say exited with code ${code}`));
      });
      this.proc.on("error", err => {
        this.proc = null;
        if (this.cancelled) resolve(); else reject(err);
      });
    });
  }

  stop() {
    this.cancelled = true;
    this.proc?.kill("SIGTERM");
    this.proc = null;
  }
}

// ─── Playback Controller ────────────────────────────────────────────────────

class PlaybackController {
  /**
   * Shared reference to the plugin's chunks array.
   * loadMore() appends to this same array so the play loop sees new items
   * immediately — no copying, no separate array.
   */
  readonly chunks: Chunk[];

  private index = 0;
  private state: PlayState = "stopped";
  private engine = new SpeechEngine();
  private jumpIndex: number | null = null;

  private loadMore: (() => Promise<boolean>) | null = null;

  private readonly settings: TTSSettings;
  private readonly onStateChange: (s: PlayState) => void;

  constructor(
    chunks: Chunk[],                          // shared reference from the plugin
    settings: TTSSettings,
    onStateChange: (s: PlayState) => void,
    loadMore: () => Promise<boolean>,
  ) {
    this.chunks = chunks;                     // store the reference, not a copy
    this.settings = settings;
    this.onStateChange = onStateChange;
    this.loadMore = loadMore;
  }

  setStartIndex(index: number) {
    this.index = Math.max(0, Math.min(index, this.chunks.length - 1));
  }

  async play() {
    if (this.state === "playing") return;
    this.state = "playing";
    this.onStateChange("playing");

    while (this.state === "playing") {
      // ── Extend chunk list if running low ────────────────────────────────
      // Trigger a DOM re-scan slightly before we run out so there's no gap.
      if (this.index + 3 >= this.chunks.length && this.loadMore) {
        const gotMore = await this.loadMore();
        // If no new chunks and we're past the end, we're done.
        if (!gotMore && this.index >= this.chunks.length) break;
      }

      if (this.index >= this.chunks.length) break;

      const { span, text } = this.chunks[this.index];

      this.clearHighlight();
      span.classList.add("tts-active");
      span.scrollIntoView({ behavior: "smooth", block: "nearest" });

      try {
        await this.engine.speak(text, this.settings.voice, this.settings.rate);
      } catch (err) {
        if (this.state !== "playing") break;
        // Log the error but DO NOT stop — skip this sentence and keep going.
        console.warn("[TTS Reader] skipping sentence due to error:", err, "| text:", text.slice(0, 60));
      }

      // Handle jump request (set by jumpTo() during playback)
      if (this.jumpIndex !== null) {
        this.index = this.jumpIndex;
        this.jumpIndex = null;
      } else if (this.state === "playing") {
        this.index++;
      }
    }

    if (this.state === "playing") {
      this.clearHighlight();
      this.state = "stopped";
      this.index = 0;
      this.onStateChange("stopped");
    }
  }

  pause() {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.engine.stop();
    this.onStateChange("paused");
  }

  resume() {
    if (this.state !== "paused") return;
    this.play();
  }

  jumpTo(index: number) {
    if (this.state === "stopped") return;
    const clamped = Math.max(0, Math.min(index, this.chunks.length - 1));
    if (this.state === "playing") {
      this.jumpIndex = clamped;
      this.engine.stop();
    } else {
      this.index = clamped;
      this.play();
    }
  }

  stop() {
    const was = this.state;
    this.state = "stopped";
    this.jumpIndex = null;
    this.engine.stop();
    this.clearHighlight();
    this.index = 0;
    if (was !== "stopped") this.onStateChange("stopped");
  }

  getState(): PlayState { return this.state; }
  getIndex(): number    { return this.index; }

  private clearHighlight() {
    this.chunks.forEach(c => c.span.classList.remove("tts-active"));
  }
}

// ─── Plugin ─────────────────────────────────────────────────────────────────

export default class TTSReaderPlugin extends Plugin {
  settings: TTSSettings;
  private controller: PlaybackController | null = null;
  private statusBar!: HTMLElement;

  /** Mode toggle button — always visible in the ribbon. */
  private ribbonModeBtn!: HTMLElement;
  /** Play / Pause button — only meaningful in Play mode. */
  private ribbonPlayBtn!: HTMLElement;

  private activePreviewEl: HTMLElement | null = null;
  private startMarkerText: string | null = null;

  /**
   * false = Writing mode (default): plugin is silent, clicks pass through normally.
   * true  = Play mode: click-to-mark, jump, pause, and play controls all active.
   */
  private playModeEnabled = false;

  async onload() {
    await this.loadSettings();
    this.applyHighlightColor();

    // ── Ribbon: mode toggle ────────────────────────────────────────────────
    // Starts as "writing mode" (volume-x icon).
    this.ribbonModeBtn = this.addRibbonIcon(
      "volume-x",
      "TTS Reader: Writing Mode — click to enable Play Mode",
      () => this.toggleMode(),
    );

    // ── Ribbon: play / pause ───────────────────────────────────────────────
    this.ribbonPlayBtn = this.addRibbonIcon(
      "play",
      "TTS Reader: Play (enable Play Mode first)",
      () => { if (this.playModeEnabled) this.togglePlayPause(); },
    );

    // ── Status bar ────────────────────────────────────────────────────────
    this.statusBar = this.addStatusBarItem();

    // ── Commands ──────────────────────────────────────────────────────────
    this.addCommand({
      id: "tts-toggle-mode",
      name: "Toggle Writing / Play Mode",
      callback: () => this.toggleMode(),
    });
    this.addCommand({
      id: "tts-play-pause",
      name: "Play / Pause",
      callback: () => { if (this.playModeEnabled) this.togglePlayPause(); },
    });
    this.addCommand({
      id: "tts-stop",
      name: "Stop",
      callback: () => { if (this.playModeEnabled) this.stopReading(); },
    });
    this.addCommand({
      id: "tts-clear-mark",
      name: "Clear start marker",
      callback: () => this.clearStartMark(),
    });

    this.registerDomEvent(document, "click", (e: MouseEvent) => this.handleClick(e));
    this.addSettingTab(new TTSSettingTab(this.app, this));

    // Render initial state (writing mode)
    this.renderModeUI();
    this.renderPlayUI("stopped");
    console.log("[TTS Reader] loaded — Writing Mode");
  }

  onunload() {
    this.stopReading();
    console.log("[TTS Reader] unloaded");
  }

  // ── Mode toggle ───────────────────────────────────────────────────────────

  private toggleMode() {
    this.playModeEnabled = !this.playModeEnabled;

    if (!this.playModeEnabled) {
      // Switching back to Writing Mode — stop any active playback
      this.stopReading();
      clearStartMarkers();
      this.startMarkerText = null;
    }

    this.renderModeUI();
    this.renderPlayUI(this.controller?.getState() ?? "stopped");

    new Notice(
      this.playModeEnabled
        ? "TTS Reader: Play Mode — click a paragraph to set start, then press ▶"
        : "TTS Reader: Writing Mode",
      2000,
    );
    console.log(`[TTS Reader] switched to ${this.playModeEnabled ? "Play" : "Writing"} Mode`);
  }

  // ── Click handler ─────────────────────────────────────────────────────────

  private handleClick(e: MouseEvent) {
    // Writing mode — do nothing, let Obsidian handle clicks normally
    if (!this.playModeEnabled) return;

    const target = e.target as HTMLElement;
    if (!target.closest(".markdown-reading-view")) return;
    if (target.closest("a, button, input, label, .internal-link, .external-link")) return;

    const state = this.controller?.getState() ?? "stopped";

    if (state === "playing" || state === "paused") {
      const sentenceSpan = target.closest<HTMLElement>(".tts-sentence");
      if (!sentenceSpan) return;

      // Click the currently-reading sentence while playing → pause
      if (state === "playing" && sentenceSpan.classList.contains("tts-active")) {
        this.controller!.pause();
        return;
      }

      // Click any other sentence → jump to it
      const idx = parseInt(sentenceSpan.dataset.ttsIdx ?? "-1", 10);
      if (idx >= 0) this.controller!.jumpTo(idx);

    } else {
      // Stopped — mark a start position
      const block = target.closest<HTMLElement>(MARK_SELECTOR);
      if (!block) return;
      const text = block.textContent?.trim() ?? "";
      if (text.length < 3) return;

      this.startMarkerText = text.slice(0, 120);
      clearStartMarkers();
      block.classList.add("tts-start-marker");
      new Notice("TTS Reader: will start from here — press ▶", 2000);
    }
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  private async togglePlayPause() {
    const state = this.controller?.getState() ?? "stopped";
    if      (state === "playing") this.controller!.pause();
    else if (state === "paused")  this.controller!.resume();
    else                          await this.startReading();
  }

  private async startReading() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) { new Notice("TTS Reader: open a markdown note first."); return; }

    if (view.getMode() !== "preview") {
      await view.setState({ mode: "preview" }, { history: false });
      await sleep(350);
    }

    const previewEl = (view as any).previewMode?.containerEl as HTMLElement | undefined;
    if (!previewEl) { new Notice("TTS Reader: could not access Reading View."); return; }

    if (this.activePreviewEl) unwrapSentences(this.activePreviewEl);
    this.activePreviewEl = previewEl;

    const chunks: Chunk[] = [];
    scanAndWrap(previewEl, chunks);
    if (chunks.length === 0) { new Notice("TTS Reader: no readable text found."); return; }

    const loadMore = async (): Promise<boolean> => {
      if (!this.activePreviewEl) return false;
      const prevLen = chunks.length;
      const lastSpan = chunks[chunks.length - 1]?.span;
      if (lastSpan) {
        lastSpan.scrollIntoView({ behavior: "instant", block: "end" });
        await sleep(250);
      }
      scanAndWrap(this.activePreviewEl, chunks);
      return chunks.length > prevLen;
    };

    // Resolve start position from click marker
    let startIndex = 0;
    if (this.startMarkerText) {
      const prefix = this.startMarkerText.slice(0, 80).toLowerCase();
      const found = chunks.findIndex(c =>
        c.text.toLowerCase().slice(0, 80).startsWith(prefix.slice(0, 40)) ||
        prefix.startsWith(c.text.toLowerCase().slice(0, 40))
      );
      if (found >= 0) startIndex = found;
      this.startMarkerText = null;
    }
    clearStartMarkers();

    this.controller = new PlaybackController(
      chunks,
      this.settings,
      state => {
        this.renderPlayUI(state);
        if (state === "stopped") {
          if (this.activePreviewEl) { unwrapSentences(this.activePreviewEl); this.activePreviewEl = null; }
          this.controller = null;
        }
      },
      loadMore,
    );

    this.controller.setStartIndex(startIndex);
    this.controller.play();
  }

  stopReading() {
    this.controller?.stop();
    this.controller = null;
    if (this.activePreviewEl) { unwrapSentences(this.activePreviewEl); this.activePreviewEl = null; }
    clearStartMarkers();
  }

  private clearStartMark() {
    this.startMarkerText = null;
    clearStartMarkers();
    new Notice("TTS Reader: start marker cleared.", 1500);
  }

  // ── UI rendering ──────────────────────────────────────────────────────────

  /** Render the mode toggle button based on playModeEnabled. */
  private renderModeUI() {
    if (this.playModeEnabled) {
      setIcon(this.ribbonModeBtn, "volume-2");
      this.ribbonModeBtn.setAttribute("aria-label", "TTS Reader: Play Mode — click to return to Writing Mode");
      this.ribbonModeBtn.addClass("tts-mode-active");
    } else {
      setIcon(this.ribbonModeBtn, "volume-x");
      this.ribbonModeBtn.setAttribute("aria-label", "TTS Reader: Writing Mode — click to enable Play Mode");
      this.ribbonModeBtn.removeClass("tts-mode-active");
    }
  }

  /** Render the play button and status bar based on current playback state. */
  private renderPlayUI(state: PlayState) {
    if (!this.playModeEnabled) {
      // Writing mode — dim the play button, clear status bar
      setIcon(this.ribbonPlayBtn, "play");
      this.ribbonPlayBtn.setAttribute("aria-label", "TTS Reader: Play (enable Play Mode first)");
      this.ribbonPlayBtn.addClass("tts-btn-disabled");
      this.statusBar.setText("");
      return;
    }

    this.ribbonPlayBtn.removeClass("tts-btn-disabled");

    const icon:  Record<PlayState, string> = { playing: "pause", paused: "play", stopped: "play" };
    const tip:   Record<PlayState, string> = {
      playing: "TTS Reader: Pause",
      paused:  "TTS Reader: Resume",
      stopped: "TTS Reader: Play",
    };
    const label: Record<PlayState, string> = { playing: "▶ Reading…", paused: "⏸ Paused", stopped: "" };

    setIcon(this.ribbonPlayBtn, icon[state]);
    this.ribbonPlayBtn.setAttribute("aria-label", tip[state]);
    this.statusBar.setText(label[state]);
  }

  applyHighlightColor() {
    document.documentElement.style.setProperty("--tts-highlight-bg", this.settings.highlightBg);
  }

  async loadSettings() { this.settings = Object.assign({}, DEFAULTS, await this.loadData()); }
  async saveSettings()  { await this.saveData(this.settings); this.applyHighlightColor(); }
}

// ─── Settings Tab ────────────────────────────────────────────────────────────

class TTSSettingTab extends PluginSettingTab {
  plugin: TTSReaderPlugin;
  constructor(app: App, plugin: TTSReaderPlugin) { super(app, plugin); this.plugin = plugin; }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "TTS Reader" });

    new Setting(containerEl)
      .setName("Voice")
      .setDesc('macOS voice name (e.g. "Samantha", "Daniel"). Leave blank for system default. Run  say -v ?  in Terminal to list voices.')
      .addText(t => t.setPlaceholder("Samantha").setValue(this.plugin.settings.voice)
        .onChange(async v => { this.plugin.settings.voice = v.trim(); await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("Speech rate")
      .setDesc("Words per minute (100 – 300). Default: 180.")
      .addSlider(s => s.setLimits(100, 300, 10).setValue(this.plugin.settings.rate).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.rate = v; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("Highlight colour")
      .setDesc('CSS colour for the active sentence. Default: rgba(255,213,0,0.38).')
      .addText(t => t.setValue(this.plugin.settings.highlightBg)
        .onChange(async v => { this.plugin.settings.highlightBg = v; await this.plugin.saveSettings(); }));

    containerEl.createEl("h3", { text: "How to use" });
    const ul = containerEl.createEl("ul", { cls: "setting-item-description" });
    [
      "Click any paragraph (while stopped) → marks start position (blue left border).",
      "Press Play → reading begins from the marked paragraph.",
      "Click the currently-reading sentence → pause.",
      "Click any other sentence (while playing/paused) → jump to it.",
      "Command: 'TTS Reader: Clear start marker' → reset to beginning.",
    ].forEach(t => ul.createEl("li", { text: t }));
  }
}

// ─── Utility ─────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }
