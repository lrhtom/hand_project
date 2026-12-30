// Pack once at export resolution. The active word must not move as its color changes.
export function captionPages(parts, maxWidth, measure) {
  const lines = [];
  let line = { width: 0, pieces: [] };
  const finish = () => {
    if (line.pieces.length) lines.push(line);
    line = { width: 0, pieces: [] };
  };
  let space = 0;
  function put(part, reserve = 0) {
    const width = measure(part.text);
    const punctuation = /^[,.!?;:，。！？、；：…]+$/u.test(part.text);
    const gap = punctuation ? 7 : 12;
    if (line.width + Math.max(gap, space) + width + reserve > maxWidth) finish();
    if (line.width) line.width += Math.max(gap, space);
    line.pieces.push({ ...part, x: line.width, width });
    line.width += width;
    space = 0;
  }

  for (const [index, source] of parts.entries()) {
    const part = source.first === undefined ? source : { ...source, text: source.text.replace(/\s+/g, ' ') };
    // Reserve room for trailing punctuation on the same line as the word.
    const closing = parts[index + 1]?.text.match(/^[,.!?;:，。！？、；：…]/u)?.[0];
    const reserve = closing ? 7 + measure(closing) : 0;
    if (part.first === undefined) {
      for (const ch of part.text) {
        if (ch === '\n') finish();
        else if (/\s/.test(ch)) space = Math.max(18, measure(' '));
        else put({ text: ch });
      }
    } else if (measure(part.text) <= maxWidth) {
      put(part, reserve);
    } else {
      // A long fingerspelled word can occupy multiple lines or pages.
      let chunk = '';
      let offset = 0;
      for (const ch of part.text) {
        if (chunk && measure(chunk + ch) > maxWidth) {
          put({ text: chunk, first: part.first + offset, last: part.first + offset + chunk.length - 1 });
          offset += chunk.length;
          chunk = '';
        }
        chunk += ch;
      }
      put({ text: chunk, first: part.first + offset, last: part.last }, reserve);
    }
  }
  finish();
  const pages = [];
  for (let i = 0; i < lines.length; i += 2) {
    const page = lines.slice(i, i + 2);
    const timed = page.flatMap(row => row.pieces).filter(piece => piece.first !== undefined);
    if (timed.length) pages.push({ lines: page, last: timed.at(-1).last });
  }
  return pages;
}

export function activeCaptionPage(pages, tokenIndex) {
  return pages.find(page => tokenIndex >= 0 && tokenIndex <= page.last) ?? pages.at(-1);
}

const FONT = '700 40px "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';

export function createCaptionPainter(ctx, top, captions, credit) {
  const { width, height } = ctx.canvas;
  ctx.font = FONT;
  const pages = captionPages(captions, width - 84, text => ctx.measureText(text).width);
  return (tokenIndex) => {
    const page = activeCaptionPage(pages, tokenIndex);
    ctx.fillStyle = '#102b35';
    ctx.fillRect(0, top, width, height - top);
    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const centerY = top + (height - top - (credit ? 26 : 0)) / 2;
    for (const [i, line] of page.lines.entries()) {
      const y = centerY + (i - (page.lines.length - 1) / 2) * 68;
      for (const piece of line.pieces) {
        const x = (width - line.width) / 2 + piece.x;
        const active = tokenIndex >= piece.first && tokenIndex <= piece.last;
        if (active) {
          ctx.fillStyle = '#83f1c9';
          ctx.beginPath();
          ctx.roundRect(x - 6, y - 28, piece.width + 12, 56, 10);
          ctx.fill();
        }
        ctx.fillStyle = active ? '#092e2a' : '#f6fbfc';
        ctx.fillText(piece.text, x, y);
      }
    }
    if (credit) {
      ctx.font = '16px "Segoe UI", sans-serif';
      ctx.fillStyle = '#afc6cb';
      ctx.textAlign = 'center';
      ctx.fillText(credit, width / 2, height - 22);
    }
  };
}
