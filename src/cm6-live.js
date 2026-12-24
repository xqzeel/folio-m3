import { EditorState, StateField, Annotation, Prec } from "@codemirror/state";
import {
  EditorView,
  Decoration,
  ViewPlugin,
  WidgetType,
  keymap,
  placeholder,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
} from "@codemirror/commands";
import {
  syntaxTree,
  indentOnInput,
  HighlightStyle,
  syntaxHighlighting,
  StreamLanguage,
} from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM, Table } from "@lezer/markdown";
import { tags as t, highlightTree } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { rust } from "@codemirror/lang-rust";
import { cpp } from "@codemirror/lang-cpp";
import { shell } from "@codemirror/legacy-modes/mode/shell";

const LANG_MAP = new Map();
function registerLang(aliases, lang) {
  for (const a of aliases) LANG_MAP.set(a, lang);
}
registerLang(["js", "javascript", "mjs", "cjs"], javascript().language);
registerLang(["jsx"], javascript({ jsx: true }).language);
registerLang(["ts", "typescript"], javascript({ typescript: true }).language);
registerLang(["tsx"], javascript({ typescript: true, jsx: true }).language);
registerLang(["py", "python", "python3"], python().language);
registerLang(["html", "htm", "svg", "xml"], html().language);
registerLang(["css", "scss"], css().language);
registerLang(["json", "jsonc"], json().language);
registerLang(["rs", "rust"], rust().language);
registerLang(["cpp", "c++", "c", "h", "hpp", "cc", "cxx"], cpp().language);
registerLang(["bash", "sh", "shell", "zsh", "console"], StreamLanguage.define(shell));

function resolveCodeLanguage(info) {
  const key = (info || "").trim().split(/\s+/)[0].toLowerCase();
  return LANG_MAP.get(key) || null;
}

const folioHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier], class: "cm-tok-keyword" },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], class: "cm-tok-string" },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], class: "cm-tok-number" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: "cm-tok-comment" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], class: "cm-tok-function" },
  { tag: [t.typeName, t.className, t.tagName, t.namespace], class: "cm-tok-type" },
  { tag: [t.attributeName, t.propertyName, t.labelName], class: "cm-tok-attr" },
  { tag: [t.operator, t.punctuation, t.bracket, t.angleBracket], class: "cm-tok-punct" },
]);

const ExternalSync = Annotation.define();

/* ============================================================================
   WIDGETS (Checkbox, Horizontal Rule, Bullet Dot, WikiLink Pill)
   ============================================================================ */

class CheckboxWidget extends WidgetType {
  constructor(checked, bracketFrom) {
    super();
    this.checked = checked;
    this.bracketFrom = bracketFrom;
  }

  eq(other) {
    return (
      other.checked === this.checked && other.bracketFrom === this.bracketFrom
    );
  }

  toDOM(view) {
    const wrap = document.createElement("span");
    wrap.className = "cm-lp-checkbox-wrap";

    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lp-checkbox";
    box.checked = this.checked;
    box.setAttribute("aria-label", this.checked ? "Completed task" : "Incomplete task");

    const toggle = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pos = this.bracketFrom;
      const slice = view.state.doc.sliceString(pos, pos + 3);
      if (slice === "[ ]" || slice === "[x]" || slice === "[X]") {
        const next = this.checked ? "[ ]" : "[x]";
        view.dispatch({
          changes: { from: pos, to: pos + 3, insert: next },
        });
      }
    };

    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    box.addEventListener("click", toggle);

    wrap.appendChild(box);
    return wrap;
  }

  ignoreEvent(event) {
    return event.type === "mousedown" || event.type === "click";
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-lp-hr";
    hr.setAttribute("role", "separator");
    return hr;
  }

  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const dot = document.createElement("span");
    dot.className = "cm-lp-bullet";
    dot.textContent = "•";
    dot.setAttribute("aria-hidden", "true");
    return dot;
  }

  ignoreEvent() {
    return false;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(target, label, onWikiLinkClick, isMissing = false) {
    super();
    this.target = target;
    this.label = label;
    this.onWikiLinkClick = onWikiLinkClick;
    this.isMissing = isMissing;
  }

  eq(other) {
    return (
      other.target === this.target &&
      other.label === this.label &&
      other.isMissing === this.isMissing
    );
  }

  toDOM() {
    const el = document.createElement("span");
    el.className = this.isMissing ? "cm-lp-wikilink is-missing" : "cm-lp-wikilink";
    el.textContent = this.label;
    el.dataset.wikilink = this.target;
    el.setAttribute("role", "link");
    el.setAttribute("tabindex", "-1");

    el.addEventListener("mousedown", (e) => {
      // Prevent placing caret when clicking a rendered wikilink pill
      if (e.button === 0 && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
    el.addEventListener("click", (e) => {
      if (e.altKey) return; // Alt+click lets user edit the raw line
      e.preventDefault();
      e.stopPropagation();
      if (typeof this.onWikiLinkClick === "function") {
        this.onWikiLinkClick(this.target);
      }
    });

    return el;
  }

  ignoreEvent(event) {
    if (event.altKey) return false;
    return event.type === "mousedown" || event.type === "click";
  }
}

class CodeBlockWidget extends WidgetType {
  constructor(lang, codeText, from, to) {
    super();
    this.lang = lang || "code";
    this.codeText = codeText;
    this.from = from;
    this.to = to;
  }

  eq(other) {
    return (
      other.lang === this.lang &&
      other.codeText === this.codeText &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view) {
    const wrap = document.createElement("div");
    wrap.className = "code-block-wrap cm-lp-code-card";

    const head = document.createElement("div");
    head.className = "code-block-head";

    const langLabel = document.createElement("span");
    langLabel.className = "code-lang-pill";

    const dot = document.createElement("span");
    dot.className = "code-lang-dot";
    dot.setAttribute("aria-hidden", "true");

    const langText = document.createElement("span");
    langText.textContent = (this.lang || "text").toUpperCase();

    langLabel.appendChild(dot);
    langLabel.appendChild(langText);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-code-btn";
    copyBtn.textContent = "Copy";
    copyBtn.setAttribute("aria-label", "Copy code block");

    const doCopy = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = this.codeText;
      const onCopied = () => {
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(onCopied).catch(() => {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand("copy"); } catch (_) {}
          document.body.removeChild(ta);
          onCopied();
        });
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (_) {}
        document.body.removeChild(ta);
        onCopied();
      }
    };

    copyBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    copyBtn.addEventListener("click", doCopy);

    head.appendChild(langLabel);
    head.appendChild(copyBtn);

    const pre = document.createElement("pre");
    const code = document.createElement("code");

    // Apply Material 3 syntax highlighting synchronously via Lezer
    const langObj = resolveCodeLanguage(this.lang);
    if (langObj && this.codeText.length > 0) {
      const tree = langObj.parser.parse(this.codeText);
      let pos = 0;
      highlightTree(tree, folioHighlightStyle, (from, to, classes) => {
        if (from > pos) {
          code.appendChild(document.createTextNode(this.codeText.slice(pos, from)));
        }
        const span = document.createElement("span");
        span.className = classes;
        span.textContent = this.codeText.slice(from, to);
        code.appendChild(span);
        pos = to;
      });
      if (pos < this.codeText.length) {
        code.appendChild(document.createTextNode(this.codeText.slice(pos)));
      }
    } else {
      code.textContent = this.codeText;
    }

    pre.appendChild(code);
    wrap.appendChild(head);
    wrap.appendChild(pre);

    // Clicking anywhere on the code card (outside Copy) enters edit mode smoothly
    wrap.addEventListener("mousedown", (e) => {
      if (e.target.closest(".copy-code-btn")) return;
      e.preventDefault();
      const doc = view.state.doc;
      const startLine = doc.lineAt(this.from).number;
      const targetLineNum = e.target.closest(".code-block-head")
        ? startLine
        : Math.min(doc.lines, startLine + 1);
      const targetLine = doc.line(targetLineNum);
      view.dispatch({
        selection: { anchor: targetLine.from },
        scrollIntoView: true,
      });
      view.focus();
    });

    return wrap;
  }

  ignoreEvent(event) {
    return event.type === "mousedown" || event.type === "click";
  }
}

function buildCodeBlockDecorations(state) {
  const decos = [];
  const doc = state.doc;
  const ranges = state.selection.ranges;

  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "FencedCode") return;
      const nFrom = node.from;
      const nTo = node.to;

      // Keep raw editable fenced code when any cursor/selection intersects the block
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (r.from <= nTo && r.to >= nFrom) {
          return false;
        }
      }

      const startLine = doc.lineAt(nFrom).number;
      const endLine = doc.lineAt(Math.max(nFrom, nTo - 1)).number;
      const openLine = doc.line(startLine);
      const closeLine = doc.line(endLine);
      const openMatch = openLine.text.match(/^\s*(?:```|~~~)\s*([^\s`~]*)/);
      if (!openMatch) return false;

      const hasCloseFence =
        endLine > startLine && /^\s*(?:```|~~~)\s*$/.test(closeLine.text);
      const lang = openMatch[1] || "text";
      const bodyStart = startLine + 1;
      const bodyEnd = hasCloseFence ? endLine - 1 : endLine;
      const codeText =
        bodyStart <= bodyEnd
          ? doc.sliceString(doc.line(bodyStart).from, doc.line(bodyEnd).to)
          : "";

      decos.push(
        Decoration.replace({
          widget: new CodeBlockWidget(lang, codeText, nFrom, nTo),
          block: true,
        }).range(nFrom, nTo)
      );
      return false;
    },
  });

  return Decoration.set(decos, true);
}

function createCodeBlockPreviewField() {
  return StateField.define({
    create(state) {
      return buildCodeBlockDecorations(state);
    },
    update(decos, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ) {
        const next = buildCodeBlockDecorations(tr.state);
        if (!tr.docChanged && decos.size === 0 && next.size === 0) {
          return decos;
        }
        return next;
      }
      return decos;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

/* ============================================================================
   GFM TABLE BLOCK WIDGET & STATEFIELD (Multi-line Decoration.replace)
   ============================================================================ */

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(delimLine) {
  return splitTableRow(delimLine).map((cell) => {
    const c = cell.trim();
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return "";
  });
}

function appendInlineMarkdown(container, text, onWikiLinkClick, doesNoteExist) {
  const tokenRe =
    /`([^`]+)`|\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*(.+?)\*|~~(.+?)~~|\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]|(^|\s)(#[a-zA-Z][a-zA-Z0-9_/-]{0,30})\b/g;
  let lastIndex = 0;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > lastIndex) {
      container.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
    }
    if (m[1] !== undefined) {
      const code = document.createElement("code");
      code.className = "cm-lp-code-inline";
      code.textContent = m[1];
      container.appendChild(code);
    } else if (m[2] !== undefined) {
      const strong = document.createElement("strong");
      const em = document.createElement("em");
      em.textContent = m[2];
      strong.appendChild(em);
      container.appendChild(strong);
    } else if (m[3] !== undefined) {
      const strong = document.createElement("strong");
      strong.textContent = m[3];
      container.appendChild(strong);
    } else if (m[4] !== undefined) {
      const em = document.createElement("em");
      em.textContent = m[4];
      container.appendChild(em);
    } else if (m[5] !== undefined) {
      const del = document.createElement("del");
      del.className = "cm-lp-strike";
      del.textContent = m[5];
      container.appendChild(del);
    } else if (m[6] !== undefined) {
      const target = m[6].trim();
      const label = (m[7] || m[6]).trim();
      const isMissing = typeof doesNoteExist === "function" ? !doesNoteExist(target) : false;
      const pill = document.createElement("span");
      pill.className = isMissing ? "cm-lp-wikilink is-missing" : "cm-lp-wikilink";
      pill.dataset.wikilink = target;
      pill.textContent = label;
      pill.addEventListener("mousedown", (e) => {
        if (e.button === 0 && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
        }
      });
      pill.addEventListener("click", (e) => {
        if (e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof onWikiLinkClick === "function") onWikiLinkClick(target);
      });
      container.appendChild(pill);
    } else if (m[9] !== undefined) {
      if (m[8]) {
        container.appendChild(document.createTextNode(m[8]));
      }
      const tag = document.createElement("span");
      tag.className = "md-tag cm-lp-tag-pill";
      tag.textContent = m[9];
      container.appendChild(tag);
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

/* ============================================================================
   CALLOUT BLOCK WIDGET & STATEFIELD (> [!NOTE], > [!TIP], etc.)
   ============================================================================ */

class CalloutWidget extends WidgetType {
  constructor(kind, title, bodyLines, from, to, onWikiLinkClick, doesNoteExist) {
    super();
    this.kind = kind;
    this.title = title;
    this.bodyLines = bodyLines;
    this.from = from;
    this.to = to;
    this.onWikiLinkClick = onWikiLinkClick;
    this.doesNoteExist = doesNoteExist;
  }

  eq(other) {
    if (
      other.kind !== this.kind ||
      other.title !== this.title ||
      other.from !== this.from ||
      other.to !== this.to ||
      other.bodyLines.length !== this.bodyLines.length
    ) {
      return false;
    }
    for (let i = 0; i < this.bodyLines.length; i++) {
      if (other.bodyLines[i] !== this.bodyLines[i]) return false;
    }
    return true;
  }

  toDOM(view) {
    const card = document.createElement("div");
    card.className = `md-callout ${this.kind} cm-lp-callout-card`;

    const focusRawLine = (lineOffset) => {
      const doc = view.state.doc;
      const startLine = doc.lineAt(this.from).number;
      const targetLineNum = Math.min(doc.lines, startLine + lineOffset);
      const targetLine = doc.line(targetLineNum);
      view.dispatch({
        selection: { anchor: targetLine.from },
        scrollIntoView: true,
      });
      view.focus();
    };

    const titleEl = document.createElement("div");
    titleEl.className = "md-callout-title";
    titleEl.textContent = this.title;
    titleEl.addEventListener("mousedown", (e) => {
      e.preventDefault();
      focusRawLine(0);
    });
    card.appendChild(titleEl);

    this.bodyLines.forEach((lineText, idx) => {
      const p = document.createElement("p");
      appendInlineMarkdown(p, lineText, this.onWikiLinkClick, this.doesNoteExist);
      p.addEventListener("mousedown", (e) => {
        if (e.target.closest(".cm-lp-wikilink")) return;
        e.preventDefault();
        focusRawLine(idx + 1);
      });
      card.appendChild(p);
    });

    card.addEventListener("mousedown", (e) => {
      if (e.target.closest(".cm-lp-wikilink") || e.target.closest("p") || e.target.closest(".md-callout-title")) {
        return;
      }
      e.preventDefault();
      focusRawLine(0);
    });

    return card;
  }

  ignoreEvent(event) {
    return event.type === "mousedown" || event.type === "click";
  }
}

function buildCalloutDecorations(state, onWikiLinkClick, doesNoteExist) {
  const decos = [];
  const doc = state.doc;
  const ranges = state.selection.ranges;

  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "Blockquote") return;
      const bFrom = node.from;
      const bTo = node.to;

      // Keep raw editable callout lines when any cursor/selection intersects the blockquote
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (r.from <= bTo && r.to >= bFrom) {
          return false;
        }
      }

      const startLine = doc.lineAt(bFrom).number;
      const endLine = doc.lineAt(Math.max(bFrom, bTo - 1)).number;
      const strippedLines = [];
      for (let ln = startLine; ln <= endLine; ln++) {
        strippedLines.push(doc.line(ln).text.replace(/^\s*>\s?/, ""));
      }

      const calloutMatch = strippedLines[0]?.match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i
      );
      if (!calloutMatch) return false;

      const kind = calloutMatch[1].toLowerCase();
      const title = (calloutMatch[2] || "").trim() || calloutMatch[1].toUpperCase();
      const bodyLines = strippedLines.slice(1);

      decos.push(
        Decoration.replace({
          widget: new CalloutWidget(
            kind,
            title,
            bodyLines,
            bFrom,
            bTo,
            onWikiLinkClick,
            doesNoteExist
          ),
          block: true,
        }).range(bFrom, bTo)
      );
      return false;
    },
  });

  return Decoration.set(decos, true);
}

function createCalloutPreviewField(onWikiLinkClick, doesNoteExist) {
  return StateField.define({
    create(state) {
      return buildCalloutDecorations(state, onWikiLinkClick, doesNoteExist);
    },
    update(decos, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ) {
        const next = buildCalloutDecorations(tr.state, onWikiLinkClick, doesNoteExist);
        if (!tr.docChanged && decos.size === 0 && next.size === 0) {
          return decos;
        }
        return next;
      }
      return decos;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

class TableWidget extends WidgetType {
  constructor(rawText, from, to, onWikiLinkClick, doesNoteExist) {
    super();
    this.rawText = rawText;
    this.from = from;
    this.to = to;
    this.onWikiLinkClick = onWikiLinkClick;
    this.doesNoteExist = doesNoteExist;
  }

  eq(other) {
    return (
      other.rawText === this.rawText &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view) {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-table-wrap";

    const lines = this.rawText.split("\n").filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      wrap.textContent = this.rawText;
      return wrap;
    }

    const headers = splitTableRow(lines[0]);
    const alignments = parseTableAlignments(lines[1]);
    const bodyLines = lines.slice(2);
    const colCount = Math.max(headers.length, alignments.length);

    const table = document.createElement("table");
    table.className = "cm-lp-table";

    const focusRawLine = (lineOffset) => {
      const doc = view.state.doc;
      const startLine = doc.lineAt(this.from).number;
      const targetLineNum = Math.min(doc.lines, startLine + lineOffset);
      const targetLine = doc.line(targetLineNum);
      view.dispatch({
        selection: { anchor: targetLine.from },
        scrollIntoView: true,
      });
      view.focus();
    };

    // Header row
    const thead = document.createElement("thead");
    const hTr = document.createElement("tr");
    hTr.addEventListener("mousedown", (e) => {
      if (e.target.closest(".cm-lp-wikilink")) return;
      e.preventDefault();
      focusRawLine(0);
    });
    for (let c = 0; c < colCount; c++) {
      const th = document.createElement("th");
      if (alignments[c]) th.style.textAlign = alignments[c];
      appendInlineMarkdown(th, headers[c] || "", this.onWikiLinkClick, this.doesNoteExist);
      hTr.appendChild(th);
    }
    thead.appendChild(hTr);
    table.appendChild(thead);

    // Body rows
    if (bodyLines.length > 0) {
      const tbody = document.createElement("tbody");
      bodyLines.forEach((rowText, idx) => {
        const cells = splitTableRow(rowText);
        const tr = document.createElement("tr");
        tr.addEventListener("mousedown", (e) => {
          if (e.target.closest(".cm-lp-wikilink")) return;
          e.preventDefault();
          focusRawLine(idx + 2);
        });
        for (let c = 0; c < colCount; c++) {
          const td = document.createElement("td");
          if (alignments[c]) td.style.textAlign = alignments[c];
          appendInlineMarkdown(td, cells[c] || "", this.onWikiLinkClick, this.doesNoteExist);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
    }

    // Fallback click on wrapper padding
    wrap.addEventListener("mousedown", (e) => {
      if (e.target.closest("tr") || e.target.closest(".cm-lp-wikilink")) return;
      e.preventDefault();
      focusRawLine(0);
    });

    wrap.appendChild(table);
    return wrap;
  }

  ignoreEvent(event) {
    return (
      event.type === "mousedown" ||
      event.type === "click" ||
      event.type === "touchstart" ||
      event.type === "touchmove"
    );
  }
}

function buildTableDecorations(state, onWikiLinkClick, doesNoteExist) {
  const decos = [];
  const doc = state.doc;
  const ranges = state.selection.ranges;

  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "Table") return;
      const tFrom = node.from;
      const tTo = node.to;
      // Check if any cursor/selection intersects this table
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (r.from <= tTo && r.to >= tFrom) {
          return false; // Reveal raw Markdown table while editing
        }
      }
      const rawText = doc.sliceString(tFrom, tTo);
      decos.push(
        Decoration.replace({
          widget: new TableWidget(rawText, tFrom, tTo, onWikiLinkClick, doesNoteExist),
          block: true,
        }).range(tFrom, tTo)
      );
      return false;
    },
  });

  return Decoration.set(decos, true);
}

function createTablePreviewField(onWikiLinkClick, doesNoteExist) {
  return StateField.define({
    create(state) {
      return buildTableDecorations(state, onWikiLinkClick, doesNoteExist);
    },
    update(decos, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ) {
        // Avoid rebuilding identical decorations when moving cursor far from any table
        const next = buildTableDecorations(tr.state, onWikiLinkClick, doesNoteExist);
        if (!tr.docChanged && decos.size === 0 && next.size === 0) {
          return decos;
        }
        return next;
      }
      return decos;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

/* ============================================================================
   OBSIDIAN-STYLE LIVE PREVIEW VIEWPLUGIN
   ============================================================================ */

function getActiveLineNumbers(state) {
  const active = new Set();
  for (const range of state.selection.ranges) {
    const startLine = state.doc.lineAt(range.from).number;
    const endLine = state.doc.lineAt(range.to).number;
    for (let n = startLine; n <= endLine; n++) {
      active.add(n);
    }
  }
  return active;
}

function overlapsRangeList(from, to, ranges) {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (from < r.to && to > r.from) return true;
  }
  return false;
}

function createLivePreviewPlugin(onWikiLinkClick, doesNoteExist) {
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = this.buildDecorations(view);
      }

      update(update) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = this.buildDecorations(update.view);
        }
      }

      buildDecorations(view) {
        const { state } = view;
        const doc = state.doc;
        const activeLines = getActiveLineNumbers(state);
        const decos = [];
        const codeRanges = []; // Ranges where inline markdown / wikilinks / tags must not be parsed
        const replacedRanges = []; // Track Decoration.replace ranges to avoid overlaps
        const styledLines = new Set();
        const headingLines = new Set();
        const quoteLines = new Set();
        const codeBlockLines = new Set();

        const safeReplace = (from, to, spec = {}) => {
          if (from >= to || from < 0 || to > doc.length) return;
          // ViewPlugin replace decorations must stay within a single line
          if (doc.lineAt(from).number !== doc.lineAt(to).number) return;
          if (overlapsRangeList(from, to, replacedRanges)) return;
          replacedRanges.push({ from, to });
          decos.push(Decoration.replace(spec).range(from, to));
        };

        const safeMark = (from, to, cls) => {
          if (from >= to || from < 0 || to > doc.length) return;
          decos.push(Decoration.mark({ class: cls }).range(from, to));
        };

        const tree = syntaxTree(state);

        // 1. Walk the Lezer Markdown syntax tree across visible ranges
        for (const { from, to } of view.visibleRanges) {
          tree.iterate({
            from,
            to,
            enter: (node) => {
              const name = node.name;
              const nFrom = node.from;
              const nTo = node.to;
              const line = doc.lineAt(nFrom);
              const isActive = activeLines.has(line.number);

              // Fenced & Indented Code Blocks (active/editing state — collapsed FencedCode is handled by codeBlockPreviewField)
              if (name === "FencedCode" || name === "CodeBlock") {
                codeRanges.push({ from: nFrom, to: nTo });
                const startLine = doc.lineAt(nFrom).number;
                const endLine = doc.lineAt(Math.max(nFrom, nTo - 1)).number;

                for (let ln = startLine; ln <= endLine; ln++) {
                  if (codeBlockLines.has(ln)) continue;
                  codeBlockLines.add(ln);
                  const lObj = doc.line(ln);
                  const classes = ["cm-lp-code-block"];
                  if (/^\s*(?:```|~~~)/.test(lObj.text)) {
                    classes.push("cm-lp-code-fence-line");
                  }
                  if (ln === startLine) classes.push("cm-lp-code-first");
                  if (ln === endLine) classes.push("cm-lp-code-last");
                  decos.push(
                    Decoration.line({ class: classes.join(" ") }).range(lObj.from)
                  );
                }
                return false; // Don't parse markdown inside code blocks
              }

              // Inline Code
              if (name === "InlineCode") {
                codeRanges.push({ from: nFrom, to: nTo });
                safeMark(nFrom, nTo, "cm-lp-code-inline");
                return; // Visit children (CodeMark)
              }

              if (name === "CodeMark") {
                const parentName = node.node.parent?.name;
                if (parentName === "InlineCode") {
                  if (!isActive) {
                    safeReplace(nFrom, nTo);
                  } else {
                    safeMark(nFrom, nTo, "cm-lp-syntax");
                  }
                }
                return;
              }

              // ATX Headings (# through ######)
              if (name.startsWith("ATXHeading")) {
                const level = Number(name.slice("ATXHeading".length)) || 1;
                if (!headingLines.has(line.number)) {
                  headingLines.add(line.number);
                  decos.push(
                    Decoration.line({ class: `cm-lp-h${level}` }).range(
                      line.from
                    )
                  );
                }
                return;
              }

              if (name === "HeaderMark") {
                // Include trailing space after `#` when hiding
                let hideTo = nTo;
                if (
                  hideTo < line.to &&
                  doc.sliceString(hideTo, hideTo + 1) === " "
                ) {
                  hideTo += 1;
                }
                if (!isActive) {
                  safeReplace(nFrom, hideTo);
                } else {
                  safeMark(nFrom, hideTo, "cm-lp-syntax");
                }
                return;
              }

              // Strong (**bold** / __bold__)
              if (name === "StrongEmphasis") {
                safeMark(nFrom, nTo, "cm-lp-strong");
                return;
              }

              // Emphasis (*italic* / _italic_)
              if (name === "Emphasis") {
                safeMark(nFrom, nTo, "cm-lp-em");
                return;
              }

              if (name === "EmphasisMark") {
                if (!isActive) {
                  safeReplace(nFrom, nTo);
                } else {
                  safeMark(nFrom, nTo, "cm-lp-syntax");
                }
                return;
              }

              // Strikethrough (~~text~~)
              if (name === "Strikethrough") {
                safeMark(nFrom, nTo, "cm-lp-strike");
                return;
              }

              if (name === "StrikethroughMark") {
                if (!isActive) {
                  safeReplace(nFrom, nTo);
                } else {
                  safeMark(nFrom, nTo, "cm-lp-syntax");
                }
                return;
              }

              // Blockquotes (> text)
              if (name === "Blockquote") {
                const startLine = doc.lineAt(nFrom).number;
                const endLine = doc.lineAt(Math.max(nFrom, nTo - 1)).number;
                for (let ln = startLine; ln <= endLine; ln++) {
                  if (!quoteLines.has(ln)) {
                    quoteLines.add(ln);
                    decos.push(
                      Decoration.line({ class: "cm-lp-quote" }).range(
                        doc.line(ln).from
                      )
                    );
                  }
                }
                return;
              }

              if (name === "QuoteMark") {
                let hideTo = nTo;
                if (
                  hideTo < line.to &&
                  doc.sliceString(hideTo, hideTo + 1) === " "
                ) {
                  hideTo += 1;
                }
                if (!isActive) {
                  safeReplace(nFrom, hideTo);
                } else {
                  safeMark(nFrom, hideTo, "cm-lp-syntax");
                }
                return;
              }

              // Horizontal Rule (---, ***, ___)
              if (name === "HorizontalRule") {
                if (!isActive) {
                  safeReplace(nFrom, nTo, { widget: new HrWidget() });
                } else {
                  safeMark(nFrom, nTo, "cm-lp-syntax");
                }
                return;
              }
            },
          });

          // 2. Per-line pass over visible lines for active-line highlight,
          //    checkboxes, bullets, [[WikiLinks]], and #tags
          const startLineNum = doc.lineAt(from).number;
          const endLineNum = doc.lineAt(to).number;

          for (let ln = startLineNum; ln <= endLineNum; ln++) {
            if (styledLines.has(ln)) continue;
            styledLines.add(ln);

            const line = doc.line(ln);
            const isActive = activeLines.has(ln);

            if (isActive) {
              decos.push(
                Decoration.line({ class: "cm-lp-active-line" }).range(line.from)
              );
            }

            if (codeBlockLines.has(ln)) continue;

            const text = line.text;

            // Checkboxes: - [ ] item or - [x] item
            const taskMatch = text.match(/^(\s*)([-*+]\s+)(\[([ xX])\])(\s?)/);
            if (taskMatch) {
              const indentLen = taskMatch[1].length;
              const markerFrom = line.from + indentLen;
              const bracketFrom = markerFrom + taskMatch[2].length;
              const markerTo = bracketFrom + taskMatch[3].length + taskMatch[5].length;
              const checked = taskMatch[4].toLowerCase() === "x";

              decos.push(
                Decoration.line({
                  class: checked
                    ? "cm-lp-task-line cm-lp-task-line-done"
                    : "cm-lp-task-line",
                }).range(line.from)
              );

              if (!isActive) {
                safeReplace(markerFrom, markerTo, {
                  widget: new CheckboxWidget(checked, bracketFrom),
                });
                if (checked && markerTo < line.to) {
                  safeMark(markerTo, line.to, "cm-lp-task-done");
                }
              } else {
                safeMark(markerFrom, markerTo, "cm-lp-syntax");
              }
            } else {
              // Unordered bullets: - item, * item, + item (not horizontal rules)
              const bulletMatch = text.match(/^(\s*)([-*+])(\s+)/);
              if (bulletMatch && !/^\s*(---+|\*\*\*+|___+)\s*$/.test(text)) {
                const indentLen = bulletMatch[1].length;
                const bFrom = line.from + indentLen;
                const bTo = bFrom + bulletMatch[2].length;
                if (!isActive) {
                  safeReplace(bFrom, bTo, { widget: new BulletWidget() });
                } else {
                  safeMark(bFrom, bTo, "cm-lp-syntax");
                }
              }
            }

            // [[WikiLinks]] and [[Target|Alias]]
            const wikiRe = /\[\[([^\]|\n]+?)(?:\|([^\]]+?))?\]\]/g;
            let wm;
            while ((wm = wikiRe.exec(text)) !== null) {
              const wFrom = line.from + wm.index;
              const wTo = wFrom + wm[0].length;
              if (overlapsRangeList(wFrom, wTo, codeRanges)) continue;

              const target = wm[1].trim();
              const label = (wm[2] || wm[1]).trim();
              const isMissing =
                typeof doesNoteExist === "function" ? !doesNoteExist(target) : false;

              if (!isActive) {
                safeReplace(wFrom, wTo, {
                  widget: new WikiLinkWidget(target, label, onWikiLinkClick, isMissing),
                });
              } else {
                safeMark(wFrom, wFrom + 2, "cm-lp-syntax");
                safeMark(wFrom + 2, wTo - 2, "cm-lp-wikilink-raw");
                safeMark(wTo - 2, wTo, "cm-lp-syntax");
              }
            }

            // #tags (skip heading markers at start of line)
            const tagRe = /(^|\s)(#[a-zA-Z0-9_/-]+)/g;
            let tm;
            while ((tm = tagRe.exec(text)) !== null) {
              const tFrom = line.from + tm.index + tm[1].length;
              const tTo = tFrom + tm[2].length;
              // Skip if this is a heading marker (# Heading)
              if (headingLines.has(ln) && tFrom === line.from) continue;
              if (overlapsRangeList(tFrom, tTo, codeRanges)) continue;
              if (overlapsRangeList(tFrom, tTo, replacedRanges)) continue;
              safeMark(tFrom, tTo, "cm-lp-tag");
            }
          }
        }

        return Decoration.set(decos, true);
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

/* ============================================================================
   FORMATTING ACTIONS (Toolbar + Keyboard Shortcuts)
   ============================================================================ */

export function applyCM6Format(view, fmt) {
  if (!view) return;

  if (fmt === "undo") {
    undo(view);
    view.focus();
    return;
  }
  if (fmt === "redo") {
    redo(view);
    view.focus();
    return;
  }

  const { state } = view;
  const sel = state.selection.main;
  const selectedText = state.sliceDoc(sel.from, sel.to);

  const wrap = (before, after, defaultText) => {
    const inner = selectedText || defaultText;
    const insert = before + inner + after;
    const anchor = selectedText ? sel.from : sel.from + before.length;
    const head = selectedText
      ? sel.from + insert.length
      : sel.from + before.length + inner.length;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor, head },
      scrollIntoView: true,
    });
  };

  const prefixLine = (prefix) => {
    const startLine = state.doc.lineAt(sel.from).number;
    const endLine = state.doc.lineAt(sel.to).number;
    const changes = [];
    for (let ln = startLine; ln <= endLine; ln++) {
      const line = state.doc.line(ln);
      changes.push({ from: line.from, to: line.from, insert: prefix });
    }
    const added = changes.length * prefix.length;
    view.dispatch({
      changes,
      selection:
        startLine === endLine
          ? { anchor: sel.from + prefix.length, head: sel.to + prefix.length }
          : { anchor: sel.from + prefix.length, head: sel.to + added },
      scrollIntoView: true,
    });
  };

  switch (fmt) {
    case "bold":
      wrap("**", "**", "bold text");
      break;
    case "italic":
      wrap("*", "*", "italic text");
      break;
    case "heading":
      prefixLine("## ");
      break;
    case "bullet":
      prefixLine("- ");
      break;
    case "checklist":
      prefixLine("- [ ] ");
      break;
    case "wikilink":
      wrap("[[", "]]", "Note Title");
      break;
    case "tag":
      wrap("#", "", "tag");
      break;
    case "code":
      if (selectedText.includes("\n")) wrap("```\n", "\n```", "code");
      else wrap("`", "`", "code");
      break;
    case "quote":
      prefixLine("> ");
      break;
    case "callout": {
      const insert = "\n> [!NOTE] Title\n> Key detail here.\n";
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      break;
    }
    case "table": {
      const insert =
        "\n| Column 1 | Column 2 |\n| :--- | :--- |\n| Value A | Value B |\n";
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      break;
    }
    default:
      break;
  }

  view.focus();
}

/* ============================================================================
   NATIVE MARKDOWN LIST / TASK / BLOCKQUOTE ENTER & BACKSPACE
   ============================================================================ */

function handleMarkdownEnter(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;

  const line = state.doc.lineAt(sel.from);
  const textBefore = line.text.slice(0, sel.from - line.from);
  const textAfter = line.text.slice(sel.from - line.from);

  // Skip inside fenced code blocks
  let inCode = false;
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name === "FencedCode" || node.name === "CodeBlock") {
        inCode = true;
        return false;
      }
    },
  });
  if (inCode) return false;

  // 1. Task list item: - [ ] text or - [x] text
  const taskMatch = line.text.match(/^(\s*)([-*+])\s+\[([ xX])\](\s+)(.*)$/);
  if (taskMatch) {
    const [, indent, bullet, , , content] = taskMatch;
    if (content.trim() === "" && textAfter.trim() === "") {
      // Double-Enter exit: clear empty task marker
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: "" },
        selection: { anchor: line.from },
        scrollIntoView: true,
      });
      return true;
    }
    const prefixLen = indent.length + bullet.length + 5; // " [ ] "
    if (sel.from - line.from >= prefixLen) {
      const insert = `\n${indent}${bullet} [ ] `;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      return true;
    }
  }

  // 2. Unordered bullet list: - item, * item, + item
  const bulletMatch = line.text.match(/^(\s*)([-*+])(\s+)(.*)$/);
  if (bulletMatch && !/^\s*(---+|\*\*\*+|___+)\s*$/.test(line.text)) {
    const [, indent, bullet, , content] = bulletMatch;
    if (content.trim() === "" && textAfter.trim() === "") {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: "" },
        selection: { anchor: line.from },
        scrollIntoView: true,
      });
      return true;
    }
    if (textBefore.length >= indent.length + bullet.length + 1) {
      const insert = `\n${indent}${bullet} `;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      return true;
    }
  }

  // 3. Ordered list: 1. item
  const numMatch = line.text.match(/^(\s*)(\d+)([.)])(\s+)(.*)$/);
  if (numMatch) {
    const [, indent, numStr, punct, , content] = numMatch;
    if (content.trim() === "" && textAfter.trim() === "") {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: "" },
        selection: { anchor: line.from },
        scrollIntoView: true,
      });
      return true;
    }
    if (textBefore.length >= indent.length + numStr.length + 2) {
      const nextNum = parseInt(numStr, 10) + 1;
      const insert = `\n${indent}${nextNum}${punct} `;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      return true;
    }
  }

  // 4. Blockquote: > text
  const quoteMatch = line.text.match(/^(\s*>\s?)(.*)$/);
  if (quoteMatch) {
    const [, prefix, content] = quoteMatch;
    if (content.trim() === "" && textAfter.trim() === "") {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: "" },
        selection: { anchor: line.from },
        scrollIntoView: true,
      });
      return true;
    }
    if (textBefore.length >= prefix.length) {
      const insert = `\n${prefix.endsWith(" ") ? prefix : prefix + " "}`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      });
      return true;
    }
  }

  return false;
}

function handleMarkdownBackspace(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;

  const line = state.doc.lineAt(sel.from);
  const col = sel.from - line.from;
  if (col === 0) return false;

  const before = line.text.slice(0, col);
  // If cursor sits right after an empty task/bullet/ordered/blockquote prefix, remove it cleanly
  const markerMatch = before.match(
    /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)$/
  );
  if (markerMatch) {
    const indent = markerMatch[1];
    // If indented, unindent first; otherwise remove the marker completely
    if (indent.length >= 2) {
      view.dispatch({
        changes: { from: line.from, to: line.from + 2, insert: "" },
        selection: { anchor: sel.from - 2 },
        scrollIntoView: true,
      });
    } else {
      view.dispatch({
        changes: { from: line.from, to: sel.from, insert: "" },
        selection: { anchor: line.from },
        scrollIntoView: true,
      });
    }
    return true;
  }

  return false;
}

/* ============================================================================
   SMART AUTO-PAIR WRAP ON SELECTION (Matches Folio M3 autoPair behavior)
   ============================================================================ */

const WRAP_PAIRS = { "*": "*", "`": "`", "[": "]", "(": ")" };

const selectionWrapHandler = EditorView.domEventHandlers({
  keydown(event, view) {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const close = WRAP_PAIRS[event.key];
    if (!close) return false;
    const sel = view.state.selection.main;
    if (sel.empty) return false;
    event.preventDefault();
    const inner = view.state.sliceDoc(sel.from, sel.to);
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: event.key + inner + close },
      selection: { anchor: sel.from + 1, head: sel.to + 1 },
    });
    return true;
  },
});

/* ============================================================================
   PUBLIC FACTORY: window.FolioCM6Live.createEditor(options)
   ============================================================================ */

const folioBaseTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--md-on-surface)",
  },
  ".cm-scroller": {
    backgroundColor: "transparent",
  },
  ".cm-content": {
    backgroundColor: "transparent",
    caretColor: "var(--md-primary)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--md-primary)",
  },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "color-mix(in srgb, var(--md-primary) 28%, transparent)",
  },
});

function buildExtensions({ onDocChange, onWikiLinkClick, doesNoteExist }) {
  const formattingKeymap = Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: handleMarkdownEnter,
      },
      {
        key: "Backspace",
        run: handleMarkdownBackspace,
      },
      {
        key: "Mod-b",
        run: (view) => {
          applyCM6Format(view, "bold");
          return true;
        },
      },
      {
        key: "Mod-i",
        run: (view) => {
          applyCM6Format(view, "italic");
          return true;
        },
      },
    ])
  );

  return [
    folioBaseTheme,
    history(),
    closeBrackets(),
    indentOnInput(),
    formattingKeymap,
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    selectionWrapHandler,
    markdown({
      base: markdownLanguage,
      extensions: [GFM, Table],
      codeLanguages: resolveCodeLanguage,
    }),
    syntaxHighlighting(folioHighlightStyle),
    EditorView.lineWrapping,
    placeholder("Start writing…"),
    createCodeBlockPreviewField(),
    createCalloutPreviewField(onWikiLinkClick, doesNoteExist),
    createTablePreviewField(onWikiLinkClick, doesNoteExist),
    createLivePreviewPlugin(onWikiLinkClick, doesNoteExist),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      const isExternal = update.transactions.some((tr) =>
        tr.annotation(ExternalSync)
      );
      if (!isExternal && typeof onDocChange === "function") {
        onDocChange(update.state.doc.toString());
      }
    }),
  ];
}

export function createEditor({
  parent,
  initialDoc = "",
  onDocChange,
  onWikiLinkClick,
  doesNoteExist,
}) {
  const extensions = buildExtensions({ onDocChange, onWikiLinkClick, doesNoteExist });

  const state = EditorState.create({
    doc: initialDoc,
    extensions,
  });

  const view = new EditorView({
    state,
    parent,
  });

  return {
    view,

    getValue() {
      return view.state.doc.toString();
    },

    /**
     * Replace document from external source (e.g. note switch or VaultSaf sync).
     * When resetHistory is true, creates a fresh EditorState so Undo won't revert
     * into a previously opened note.
     */
    setValue(text, { resetHistory = false } = {}) {
      const next = text == null ? "" : String(text);
      const current = view.state.doc.toString();
      if (!resetHistory && current === next) return;

      if (resetHistory) {
        view.setState(
          EditorState.create({
            doc: next,
            extensions,
          })
        );
        view.scrollDOM.scrollTop = 0;
      } else {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: next },
          annotations: ExternalSync.of(true),
        });
      }
    },

    applyFormat(fmt) {
      applyCM6Format(view, fmt);
    },

    focus() {
      view.focus();
    },

    hasFocus() {
      return view.hasFocus;
    },

    destroy() {
      view.destroy();
    },
  };
}

// Expose globally for offline IIFE script loading in www/index.html
if (typeof window !== "undefined") {
  window.FolioCM6Live = {
    createEditor,
    applyCM6Format,
  };
}
