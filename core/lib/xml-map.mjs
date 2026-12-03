export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderAttrs(attrs = {}) {
  const entries = Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return '';
  return ' ' + entries.map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ');
}

export function renderXmlNode(node, indent = 0) {
  const pad = '  '.repeat(indent);
  const attrs = renderAttrs(node.attrs);
  const children = node.children ?? [];
  const text = node.text;

  if (children.length === 0 && (text === undefined || text === null || text === '')) {
    return `${pad}<${node.tag}${attrs} />`;
  }

  if (children.length === 0) {
    return `${pad}<${node.tag}${attrs}>${escapeXml(text)}</${node.tag}>`;
  }

  const lines = [`${pad}<${node.tag}${attrs}>`];
  for (const child of children) {
    lines.push(renderXmlNode(child, indent + 1));
  }
  lines.push(`${pad}</${node.tag}>`);
  return lines.join('\n');
}

export function renderXmlDocument(rootNode) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${renderXmlNode(rootNode, 0)}\n`;
}

export function validateBasicXml(xmlText) {
  const text = String(xmlText).trim();
  if (!text.startsWith('<?xml')) {
    throw new Error('XML missing declaration');
  }
  const openMatch = text.match(/<([A-Za-z0-9_-]+)[\s>]/);
  if (!openMatch) throw new Error('XML missing root element');
  const rootTag = openMatch[1];
  const isSelfClosing = new RegExp(`<${rootTag}[^>]*\\/>$`).test(text);
  if (!isSelfClosing && !text.endsWith(`</${rootTag}>`)) {
    throw new Error(`XML root element <${rootTag}> not properly closed`);
  }
  return true;
}
