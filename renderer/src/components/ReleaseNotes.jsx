/* Renders a release's notes (the Markdown from release-notes.md / the GitHub
   release body) as React elements. A small parser covering what release notes
   use: headings, bullet and numbered lists, paragraphs, code blocks, bold,
   italic, inline code and links. Builds elements rather than HTML, so nothing
   in the notes is ever injected into the page. */

/* Sections meant for the GitHub release page, not for people already in the
   app: dropped along with everything under them until the next heading of the
   same or a higher level. */
const HIDDEN_SECTIONS = [/^install(ing)? the app$/i];

export default function ReleaseNotes({ markdown }) {
  const blocks = parseBlocks(stripHiddenSections(String(markdown ?? "")));
  if (!blocks.length) return null;
  return <div className="dfd-notes">{blocks.map(renderBlock)}</div>;
}

function stripHiddenSections(text) {
  const out = [];
  let hiddenLevel = 0;
  let inFence = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const heading = !inFence && line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      if (hiddenLevel && level <= hiddenLevel) hiddenLevel = 0;
      if (!hiddenLevel && HIDDEN_SECTIONS.some((re) => re.test(heading[2].trim()))) hiddenLevel = level;
    }
    if (!hiddenLevel) out.push(line);
  }
  return out.join("\n");
}

/* ---- blocks ---- */

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function parseBlocks(text) {
  const lines = text.split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = line.match(/^\s*```/);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const items = [];
      while (i < lines.length && lines[i].trim()) {
        const item = lines[i].match(LIST_ITEM);
        /* A bullet list straight after a numbered one (or the reverse) is a new list. */
        if (item && items.length && item[1].length <= items[0].indent && /\d/.test(item[2]) !== items[0].ordered) break;
        if (item) items.push({ indent: item[1].replace(/\t/g, "  ").length, ordered: /\d/.test(item[2]), start: parseInt(item[2], 10), text: item[3] });
        else if (items.length) items[items.length - 1].text += " " + lines[i].trim();
        i++;
      }
      blocks.push(buildList(items));
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ type: "quote", children: parseBlocks(quote.join("\n")) });
      continue;
    }

    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !LIST_ITEM.test(lines[i]) &&
      !/^\s*>/.test(lines[i])
    )
      para.push(lines[i++]);
    blocks.push({ type: "paragraph", lines: para.map((l) => l.trim()) });
  }

  return blocks;
}

/* Turns flat list items with indents into nested lists. */
function buildList(items) {
  const root = { type: "list", ordered: items[0]?.ordered, start: items[0]?.start, indent: items[0]?.indent ?? 0, items: [] };
  const stack = [root];
  for (const item of items) {
    while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) stack.pop();
    let list = stack[stack.length - 1];
    const parent = list.items[list.items.length - 1];
    if (item.indent > list.indent && parent) {
      list = { type: "list", ordered: item.ordered, start: item.start, indent: item.indent, items: [] };
      parent.children.push(list);
      stack.push(list);
    }
    list.items.push({ text: item.text, children: [] });
  }
  return root;
}

function renderBlock(block, key) {
  switch (block.type) {
    case "heading": {
      const Tag = `h${Math.min(block.level + 2, 6)}`;
      return <Tag key={key}>{renderInline(block.text)}</Tag>;
    }
    case "list":
      return renderList(block, key);
    case "code":
      return (
        <pre key={key}>
          <code>{block.text}</code>
        </pre>
      );
    case "quote":
      return <blockquote key={key}>{block.children.map(renderBlock)}</blockquote>;
    case "rule":
      return <hr key={key} />;
    default:
      return (
        <p key={key}>
          {block.lines.map((line, i) => (
            <span key={i}>
              {i > 0 && <br />}
              {renderInline(line)}
            </span>
          ))}
        </p>
      );
  }
}

function renderList(list, key) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag key={key} start={list.ordered && list.start !== 1 ? list.start : undefined}>
      {list.items.map((item, i) => (
        <li key={i}>
          {renderInline(item.text)}
          {item.children.map(renderList)}
        </li>
      ))}
    </Tag>
  );
}

/* ---- inline ---- */

const INLINE = new RegExp(
  [
    /`([^`]+)`/.source, // 1 code
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.source, // 2 text, 3 url
    /\*\*([^*]+?)\*\*|__([^_]+?)__/.source, // 4, 5 bold
    /\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/.source, // 6, 7 italic
    /~~([^~]+?)~~/.source, // 8 strikethrough
    /(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/.source, // 9 bare url
  ].join("|"),
  "g"
);

function renderInline(text, keyPrefix = "") {
  const out = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyPrefix}${n++}`;
    if (m[1] != null) out.push(<code key={key}>{m[1]}</code>);
    else if (m[2] != null) out.push(<NoteLink key={key} href={m[3]}>{renderInline(m[2], `${key}-`)}</NoteLink>);
    else if (m[4] != null || m[5] != null) out.push(<strong key={key}>{renderInline(m[4] ?? m[5], `${key}-`)}</strong>);
    else if (m[6] != null || m[7] != null) out.push(<em key={key}>{renderInline(m[6] ?? m[7], `${key}-`)}</em>);
    else if (m[8] != null) out.push(<del key={key}>{renderInline(m[8], `${key}-`)}</del>);
    else if (m[9] != null) out.push(<NoteLink key={key} href={m[9]}>{m[9]}</NoteLink>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function NoteLink({ href, children }) {
  /* Only web links, opened in the browser rather than inside the app. */
  if (!/^https?:\/\//i.test(href)) return <>{children}</>;
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        window.disfuse?.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}
