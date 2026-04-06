var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => TTSReaderPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");
var import_child_process = require("child_process");
var DEFAULTS = {
  voice: "",
  rate: 180,
  highlightBg: "rgba(255, 213, 0, 0.38)"
};
var ABBREV = /* @__PURE__ */ new Set([
  "Mr",
  "Mrs",
  "Ms",
  "Dr",
  "Prof",
  "Sr",
  "Jr",
  "Rev",
  "vs",
  "etc",
  "Inc",
  "Ltd",
  "Co",
  "Corp",
  "Dept",
  "Fig",
  "No",
  "Vol",
  "Ch",
  "e.g",
  "i.e",
  "ca",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
]);
function splitSentences(text) {
  var _a, _b, _c;
  text = text.replace(/\s+/g, " ").trim();
  if (!text)
    return [];
  const results = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "?" && ch !== "!")
      continue;
    if (ch === "." && text[i + 1] === "." && text[i + 2] === ".") {
      i += 2;
      continue;
    }
    if (ch === "." && /\d/.test((_a = text[i - 1]) != null ? _a : "") && /\d/.test((_b = text[i + 1]) != null ? _b : ""))
      continue;
    if (ch === ".") {
      const word = (_c = text.slice(0, i).split(/[\s(]/).pop()) != null ? _c : "";
      if (ABBREV.has(word) || /^[A-Z]$/.test(word))
        continue;
    }
    const trimmed = text.slice(i + 1).trimStart();
    if (trimmed.length === 0 || /^[A-Z"'([\u2018\u201C]/.test(trimmed)) {
      const s = text.slice(start, i + 1).trim();
      if (s.length > 1)
        results.push(s);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail.length > 1)
    results.push(tail);
  return results.filter((s) => s.length > 1);
}
function stripMarkdown(raw) {
  return raw.replace(/```[\s\S]*?```/g, "").replace(/`[^`]+`/g, "").replace(/!\[.*?\]\(.*?\)/g, "").replace(/\[(.+?)\]\(.+?\)/g, "$1").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/_(.+?)_/g, "$1").replace(/~~(.+?)~~/g, "$1").replace(/#{1,6}\s+/g, "").replace(/>\s*/g, "").replace(/^[-*+]\s+/gm, "").replace(/^\d+\.\s+/gm, "").replace(/\|/g, " ").replace(/\s+/g, " ").trim();
}
var BLOCK_TAGS = "p, h1, h2, h3, h4, h5, h6, li, blockquote p, td, th";
var BLOCK_SELECTOR = BLOCK_TAGS.split(",").map((t) => `.markdown-preview-section ${t.trim()}`).join(", ");
var MARK_SELECTOR = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "li"].map((t) => `.markdown-reading-view ${t}`).join(", ");
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function scanAndWrap(container, chunks) {
  const baseIdx = chunks.length;
  container.querySelectorAll(BLOCK_SELECTOR).forEach((block) => {
    var _a, _b;
    if (block.dataset.ttsDone === "1")
      return;
    if (block.closest("pre, .frontmatter"))
      return;
    const raw = (_b = (_a = block.textContent) == null ? void 0 : _a.trim()) != null ? _b : "";
    if (raw.length < 3)
      return;
    const sentences = splitSentences(raw);
    if (sentences.length === 0)
      return;
    block.dataset.ttsDone = "1";
    if (sentences.length === 1) {
      const span = document.createElement("span");
      span.className = "tts-sentence";
      while (block.firstChild)
        span.appendChild(block.firstChild);
      block.appendChild(span);
      chunks.push({ span, text: raw });
    } else {
      block.dataset.ttsOrig = block.innerHTML;
      let remaining = raw;
      let html = "";
      for (const sentence of sentences) {
        const idx = remaining.indexOf(sentence);
        if (idx < 0)
          continue;
        if (idx > 0)
          html += escapeHtml(remaining.slice(0, idx));
        html += `<span class="tts-sentence">${escapeHtml(sentence)}</span>`;
        remaining = remaining.slice(idx + sentence.length);
      }
      html += escapeHtml(remaining);
      block.innerHTML = html;
      block.querySelectorAll(".tts-sentence").forEach((span) => {
        var _a2;
        chunks.push({ span, text: (_a2 = span.textContent) != null ? _a2 : "" });
      });
    }
  });
  for (let i = baseIdx; i < chunks.length; i++) {
    chunks[i].span.dataset.ttsIdx = String(i);
  }
  return chunks;
}
function unwrapSentences(container) {
  container.querySelectorAll("[data-tts-orig]").forEach((block) => {
    block.innerHTML = block.dataset.ttsOrig;
    delete block.dataset.ttsOrig;
  });
  container.querySelectorAll(".tts-sentence").forEach((span) => {
    const parent = span.parentElement;
    if (!parent)
      return;
    while (span.firstChild)
      parent.insertBefore(span.firstChild, span);
    span.remove();
  });
  container.querySelectorAll("[data-tts-done]").forEach((block) => {
    delete block.dataset.ttsDone;
  });
}
function clearStartMarkers() {
  document.querySelectorAll(".tts-start-marker").forEach((el) => el.classList.remove("tts-start-marker"));
}
var SpeechEngine = class {
  constructor() {
    this.proc = null;
    this.cancelled = false;
  }
  speak(text, voice, rate) {
    this.cancelled = false;
    const clean = stripMarkdown(text);
    if (!clean)
      return Promise.resolve();
    return new Promise((resolve, reject) => {
      const args = ["-r", String(rate)];
      if (voice)
        args.push("-v", voice);
      args.push(clean);
      this.proc = (0, import_child_process.spawn)("/usr/bin/say", args);
      this.proc.on("close", (code) => {
        this.proc = null;
        if (this.cancelled || code === 0)
          resolve();
        else
          reject(new Error(`say exited with code ${code}`));
      });
      this.proc.on("error", (err) => {
        this.proc = null;
        if (this.cancelled)
          resolve();
        else
          reject(err);
      });
    });
  }
  stop() {
    var _a;
    this.cancelled = true;
    (_a = this.proc) == null ? void 0 : _a.kill("SIGTERM");
    this.proc = null;
  }
};
var PlaybackController = class {
  constructor(chunks, settings, onStateChange, loadMore) {
    this.index = 0;
    this.state = "stopped";
    this.engine = new SpeechEngine();
    this.jumpIndex = null;
    this.loadMore = null;
    this.chunks = chunks;
    this.settings = settings;
    this.onStateChange = onStateChange;
    this.loadMore = loadMore;
  }
  setStartIndex(index) {
    this.index = Math.max(0, Math.min(index, this.chunks.length - 1));
  }
  async play() {
    if (this.state === "playing")
      return;
    this.state = "playing";
    this.onStateChange("playing");
    while (this.state === "playing") {
      if (this.index + 3 >= this.chunks.length && this.loadMore) {
        const gotMore = await this.loadMore();
        if (!gotMore && this.index >= this.chunks.length)
          break;
      }
      if (this.index >= this.chunks.length)
        break;
      const { span, text } = this.chunks[this.index];
      this.clearHighlight();
      span.classList.add("tts-active");
      span.scrollIntoView({ behavior: "smooth", block: "nearest" });
      try {
        await this.engine.speak(text, this.settings.voice, this.settings.rate);
      } catch (err) {
        if (this.state !== "playing")
          break;
        console.warn("[TTS Reader] skipping sentence due to error:", err, "| text:", text.slice(0, 60));
      }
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
    if (this.state !== "playing")
      return;
    this.state = "paused";
    this.engine.stop();
    this.onStateChange("paused");
  }
  resume() {
    if (this.state !== "paused")
      return;
    this.play();
  }
  jumpTo(index) {
    if (this.state === "stopped")
      return;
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
    if (was !== "stopped")
      this.onStateChange("stopped");
  }
  getState() {
    return this.state;
  }
  getIndex() {
    return this.index;
  }
  clearHighlight() {
    this.chunks.forEach((c) => c.span.classList.remove("tts-active"));
  }
};
var TTSReaderPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    this.controller = null;
    this.activePreviewEl = null;
    this.startMarkerText = null;
    /**
     * false = Writing mode (default): plugin is silent, clicks pass through normally.
     * true  = Play mode: click-to-mark, jump, pause, and play controls all active.
     */
    this.playModeEnabled = false;
  }
  async onload() {
    await this.loadSettings();
    this.applyHighlightColor();
    this.ribbonModeBtn = this.addRibbonIcon(
      "volume-x",
      "TTS Reader: Writing Mode \u2014 click to enable Play Mode",
      () => this.toggleMode()
    );
    this.ribbonPlayBtn = this.addRibbonIcon(
      "play",
      "TTS Reader: Play (enable Play Mode first)",
      () => {
        if (this.playModeEnabled)
          this.togglePlayPause();
      }
    );
    this.statusBar = this.addStatusBarItem();
    this.addCommand({
      id: "tts-toggle-mode",
      name: "Toggle Writing / Play Mode",
      callback: () => this.toggleMode()
    });
    this.addCommand({
      id: "tts-play-pause",
      name: "Play / Pause",
      callback: () => {
        if (this.playModeEnabled)
          this.togglePlayPause();
      }
    });
    this.addCommand({
      id: "tts-stop",
      name: "Stop",
      callback: () => {
        if (this.playModeEnabled)
          this.stopReading();
      }
    });
    this.addCommand({
      id: "tts-clear-mark",
      name: "Clear start marker",
      callback: () => this.clearStartMark()
    });
    this.registerDomEvent(document, "click", (e) => this.handleClick(e));
    this.addSettingTab(new TTSSettingTab(this.app, this));
    this.renderModeUI();
    this.renderPlayUI("stopped");
    console.log("[TTS Reader] loaded \u2014 Writing Mode");
  }
  onunload() {
    this.stopReading();
    console.log("[TTS Reader] unloaded");
  }
  // ── Mode toggle ───────────────────────────────────────────────────────────
  toggleMode() {
    var _a, _b;
    this.playModeEnabled = !this.playModeEnabled;
    if (!this.playModeEnabled) {
      this.stopReading();
      clearStartMarkers();
      this.startMarkerText = null;
    }
    this.renderModeUI();
    this.renderPlayUI((_b = (_a = this.controller) == null ? void 0 : _a.getState()) != null ? _b : "stopped");
    new import_obsidian.Notice(
      this.playModeEnabled ? "TTS Reader: Play Mode \u2014 click a paragraph to set start, then press \u25B6" : "TTS Reader: Writing Mode",
      2e3
    );
    console.log(`[TTS Reader] switched to ${this.playModeEnabled ? "Play" : "Writing"} Mode`);
  }
  // ── Click handler ─────────────────────────────────────────────────────────
  handleClick(e) {
    var _a, _b, _c, _d, _e;
    if (!this.playModeEnabled)
      return;
    const target = e.target;
    if (!target.closest(".markdown-reading-view"))
      return;
    if (target.closest("a, button, input, label, .internal-link, .external-link"))
      return;
    const state = (_b = (_a = this.controller) == null ? void 0 : _a.getState()) != null ? _b : "stopped";
    if (state === "playing" || state === "paused") {
      const sentenceSpan = target.closest(".tts-sentence");
      if (!sentenceSpan)
        return;
      if (state === "playing" && sentenceSpan.classList.contains("tts-active")) {
        this.controller.pause();
        return;
      }
      const idx = parseInt((_c = sentenceSpan.dataset.ttsIdx) != null ? _c : "-1", 10);
      if (idx >= 0)
        this.controller.jumpTo(idx);
    } else {
      const block = target.closest(MARK_SELECTOR);
      if (!block)
        return;
      const text = (_e = (_d = block.textContent) == null ? void 0 : _d.trim()) != null ? _e : "";
      if (text.length < 3)
        return;
      this.startMarkerText = text.slice(0, 120);
      clearStartMarkers();
      block.classList.add("tts-start-marker");
      new import_obsidian.Notice("TTS Reader: will start from here \u2014 press \u25B6", 2e3);
    }
  }
  // ── Playback ──────────────────────────────────────────────────────────────
  async togglePlayPause() {
    var _a, _b;
    const state = (_b = (_a = this.controller) == null ? void 0 : _a.getState()) != null ? _b : "stopped";
    if (state === "playing")
      this.controller.pause();
    else if (state === "paused")
      this.controller.resume();
    else
      await this.startReading();
  }
  async startReading() {
    var _a;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian.MarkdownView);
    if (!view) {
      new import_obsidian.Notice("TTS Reader: open a markdown note first.");
      return;
    }
    if (view.getMode() !== "preview") {
      await view.setState({ mode: "preview" }, { history: false });
      await sleep(350);
    }
    const previewEl = (_a = view.previewMode) == null ? void 0 : _a.containerEl;
    if (!previewEl) {
      new import_obsidian.Notice("TTS Reader: could not access Reading View.");
      return;
    }
    if (this.activePreviewEl)
      unwrapSentences(this.activePreviewEl);
    this.activePreviewEl = previewEl;
    const chunks = [];
    scanAndWrap(previewEl, chunks);
    if (chunks.length === 0) {
      new import_obsidian.Notice("TTS Reader: no readable text found.");
      return;
    }
    const loadMore = async () => {
      var _a2;
      if (!this.activePreviewEl)
        return false;
      const prevLen = chunks.length;
      const lastSpan = (_a2 = chunks[chunks.length - 1]) == null ? void 0 : _a2.span;
      if (lastSpan) {
        lastSpan.scrollIntoView({ behavior: "instant", block: "end" });
        await sleep(250);
      }
      scanAndWrap(this.activePreviewEl, chunks);
      return chunks.length > prevLen;
    };
    let startIndex = 0;
    if (this.startMarkerText) {
      const prefix = this.startMarkerText.slice(0, 80).toLowerCase();
      const found = chunks.findIndex(
        (c) => c.text.toLowerCase().slice(0, 80).startsWith(prefix.slice(0, 40)) || prefix.startsWith(c.text.toLowerCase().slice(0, 40))
      );
      if (found >= 0)
        startIndex = found;
      this.startMarkerText = null;
    }
    clearStartMarkers();
    this.controller = new PlaybackController(
      chunks,
      this.settings,
      (state) => {
        this.renderPlayUI(state);
        if (state === "stopped") {
          if (this.activePreviewEl) {
            unwrapSentences(this.activePreviewEl);
            this.activePreviewEl = null;
          }
          this.controller = null;
        }
      },
      loadMore
    );
    this.controller.setStartIndex(startIndex);
    this.controller.play();
  }
  stopReading() {
    var _a;
    (_a = this.controller) == null ? void 0 : _a.stop();
    this.controller = null;
    if (this.activePreviewEl) {
      unwrapSentences(this.activePreviewEl);
      this.activePreviewEl = null;
    }
    clearStartMarkers();
  }
  clearStartMark() {
    this.startMarkerText = null;
    clearStartMarkers();
    new import_obsidian.Notice("TTS Reader: start marker cleared.", 1500);
  }
  // ── UI rendering ──────────────────────────────────────────────────────────
  /** Render the mode toggle button based on playModeEnabled. */
  renderModeUI() {
    if (this.playModeEnabled) {
      (0, import_obsidian.setIcon)(this.ribbonModeBtn, "volume-2");
      this.ribbonModeBtn.setAttribute("aria-label", "TTS Reader: Play Mode \u2014 click to return to Writing Mode");
      this.ribbonModeBtn.addClass("tts-mode-active");
    } else {
      (0, import_obsidian.setIcon)(this.ribbonModeBtn, "volume-x");
      this.ribbonModeBtn.setAttribute("aria-label", "TTS Reader: Writing Mode \u2014 click to enable Play Mode");
      this.ribbonModeBtn.removeClass("tts-mode-active");
    }
  }
  /** Render the play button and status bar based on current playback state. */
  renderPlayUI(state) {
    if (!this.playModeEnabled) {
      (0, import_obsidian.setIcon)(this.ribbonPlayBtn, "play");
      this.ribbonPlayBtn.setAttribute("aria-label", "TTS Reader: Play (enable Play Mode first)");
      this.ribbonPlayBtn.addClass("tts-btn-disabled");
      this.statusBar.setText("");
      return;
    }
    this.ribbonPlayBtn.removeClass("tts-btn-disabled");
    const icon = { playing: "pause", paused: "play", stopped: "play" };
    const tip = {
      playing: "TTS Reader: Pause",
      paused: "TTS Reader: Resume",
      stopped: "TTS Reader: Play"
    };
    const label = { playing: "\u25B6 Reading\u2026", paused: "\u23F8 Paused", stopped: "" };
    (0, import_obsidian.setIcon)(this.ribbonPlayBtn, icon[state]);
    this.ribbonPlayBtn.setAttribute("aria-label", tip[state]);
    this.statusBar.setText(label[state]);
  }
  applyHighlightColor() {
    document.documentElement.style.setProperty("--tts-highlight-bg", this.settings.highlightBg);
  }
  async loadSettings() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.applyHighlightColor();
  }
};
var TTSSettingTab = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "TTS Reader" });
    new import_obsidian.Setting(containerEl).setName("Voice").setDesc('macOS voice name (e.g. "Samantha", "Daniel"). Leave blank for system default. Run  say -v ?  in Terminal to list voices.').addText((t) => t.setPlaceholder("Samantha").setValue(this.plugin.settings.voice).onChange(async (v) => {
      this.plugin.settings.voice = v.trim();
      await this.plugin.saveSettings();
    }));
    new import_obsidian.Setting(containerEl).setName("Speech rate").setDesc("Words per minute (100 \u2013 300). Default: 180.").addSlider((s) => s.setLimits(100, 300, 10).setValue(this.plugin.settings.rate).setDynamicTooltip().onChange(async (v) => {
      this.plugin.settings.rate = v;
      await this.plugin.saveSettings();
    }));
    new import_obsidian.Setting(containerEl).setName("Highlight colour").setDesc("CSS colour for the active sentence. Default: rgba(255,213,0,0.38).").addText((t) => t.setValue(this.plugin.settings.highlightBg).onChange(async (v) => {
      this.plugin.settings.highlightBg = v;
      await this.plugin.saveSettings();
    }));
    containerEl.createEl("h3", { text: "How to use" });
    const ul = containerEl.createEl("ul", { cls: "setting-item-description" });
    [
      "Click any paragraph (while stopped) \u2192 marks start position (blue left border).",
      "Press Play \u2192 reading begins from the marked paragraph.",
      "Click the currently-reading sentence \u2192 pause.",
      "Click any other sentence (while playing/paused) \u2192 jump to it.",
      "Command: 'TTS Reader: Clear start marker' \u2192 reset to beginning."
    ].forEach((t) => ul.createEl("li", { text: t }));
  }
};
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
