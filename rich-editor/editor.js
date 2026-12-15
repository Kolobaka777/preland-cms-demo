(async function () {
  const channel = 'preland-rich-text';
  const parentOrigin = location.origin;
  const send = (type, fields = {}) => window.parent.postMessage({ channel, type, ...fields }, parentOrigin);

  function sandboxedLinkForm(editor) {
    const form = Jodit.defaultOptions.link.formTemplate(editor);
    const insert = form.container.querySelector('button[type="submit"]');
    function submit() {
      form.submit();
      report();
    }
    // The sandbox blocks native form submission, including the submit event.
    insert.type = 'button';
    insert.addEventListener('click', submit);
    form.container.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    });
    return form;
  }

  let editor;
  try {
    editor = Jodit.make('#editor-content', {
      language: 'ru',
      height: '100%',
      minHeight: 0,
      allowResizeY: false,
      statusbar: false,
      toolbarAdaptive: false,
      toolbarSticky: false,
      buttons: [
        'undo', 'redo', '|', 'paragraph', '|', 'bold', 'italic', 'underline', 'strikethrough', 'eraser',
        '|', 'ol', 'ul', '|', 'link', 'unlink', 'table', '|', 'left', 'center', 'right', 'brush',
      ],
      controls: {
        paragraph: { list: { p: 'Абзац', h1: 'Заголовок 1', h2: 'Заголовок 2', h3: 'Заголовок 3', h4: 'Заголовок 4', h5: 'Заголовок 5', h6: 'Заголовок 6', blockquote: 'Цитата' } },
      },
      disablePlugins: ['paste', 'pasteFromWord', 'pasteStorage', 'dragAndDrop', 'dragAndDropElement', 'file', 'imageProperties'],
      link: {
        formTemplate: sandboxedLinkForm,
        processPastedLink: false,
        processVideoLink: false,
        modeClassName: false,
        noFollowCheckbox: false,
        openInNewTabCheckbox: false,
      },
    });
    await editor.waitForReady();
  } catch (error) {
    console.error('Не удалось запустить текстовый редактор.', error);
    send('error');
    return;
  }

  const field = editor.editor;
  field.setAttribute('role', 'textbox');
  field.setAttribute('aria-multiline', 'true');
  field.setAttribute('aria-label', 'Текст документа');

  // Keep the anchors outside Jodit's HTML, including while copying or undoing.
  let comments;
  let highlightTimer;
  const marked = new Map();
  function selectionAnchor() {
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!field.contains(range.commonAncestorContainer)) return null;
    const raw = range.toString();
    const quote = raw.trim();
    if (!quote) return null;
    if (quote.length > 2000) return { tooLong: true };
    const before = document.createRange();
    before.selectNodeContents(field);
    before.setEnd(range.startContainer, range.startOffset);
    const offset = before.toString().length + raw.indexOf(quote);
    const text = field.textContent;
    const end = offset + quote.length;
    return { quote, offset, prefix: text.slice(Math.max(0, offset - 64), offset), suffix: text.slice(end, end + 64) };
  }
  document.addEventListener('selectionchange', () => {
    if (comments && document.hasFocus()) send('selection', { anchor: selectionAnchor() });
  });
  field.addEventListener('keydown', event => {
    if (comments && (event.ctrlKey || event.metaKey) && event.altKey && event.code === 'KeyM') {
      event.preventDefault();
      send('compose', { anchor: selectionAnchor() });
    }
  });

  // Prefer the same surrounding words when an earlier edit shifts a repeated phrase.
  function locate(text, { quote, offset, prefix, suffix }) {
    if (!quote) return -1;
    if (text.startsWith(prefix + quote + suffix, offset - prefix.length)) return offset;
    let best = -1;
    let score = -1;
    for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
      let left = 0;
      let right = 0;
      while (left < prefix.length && text[at - 1 - left] === prefix[prefix.length - 1 - left]) left++;
      while (right < suffix.length && text[at + quote.length + right] === suffix[right]) right++;
      if (left + right > score || (left + right === score && Math.abs(offset - at) < Math.abs(offset - best))) {
        score = left + right;
        best = at;
      }
    }
    return best;
  }
  // Jodit inserts temporary selection markers when focus moves to the comment form.
  function commentIndex() {
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('[data-jodit-temp]')) continue;
      nodes.push({ node, pos: text.length });
      text += node.data;
    }
    return { text, nodes };
  }
  function commentRange({ text, nodes }, anchor) {
    const start = locate(text, anchor);
    if (start < 0) return null;
    const end = start + anchor.quote.length;
    const range = document.createRange();
    for (const { node, pos } of nodes) {
      if (pos <= start && start < pos + node.length) range.setStart(node, start - pos);
      if (end <= pos + node.length) {
        range.setEnd(node, end - pos);
        return range;
      }
    }
    return null;
  }
  function highlightComments() {
    if (!comments || !window.Highlight || !CSS.highlights) return;
    marked.clear();
    if (!comments.length) return CSS.highlights.delete('comments');
    const index = commentIndex();
    const highlight = new window.Highlight();
    for (const { id, anchor } of comments) {
      const range = commentRange(index, anchor);
      if (!range) continue;
      marked.set(id, range);
      highlight.add(range);
    }
    CSS.highlights.set('comments', highlight);
  }
  field.addEventListener('click', () => {
    const selection = document.getSelection();
    if (!selection?.anchorNode || !selection.isCollapsed) return;
    for (const [id, range] of marked) {
      if (range.isPointInRange(selection.anchorNode, selection.anchorOffset)) {
        send('comment', { id });
        break;
      }
    }
  });
  function jumpTo(anchor) {
    field.focus({ preventScroll: true });
    const range = commentRange(commentIndex(), anchor);
    if (!range) return send('missing');
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    range.startContainer.parentElement.scrollIntoView({ block: 'center' });
  }

  let setting = false;
  let lastHtml = editor.value;
  function report() {
    if (setting) return;
    const html = editor.value;
    if (html !== lastHtml) {
      send('change', { html });
      if (comments?.length) {
        clearTimeout(highlightTimer);
        highlightTimer = setTimeout(highlightComments, 150);
      }
    }
    lastHtml = html;
  }

  field.addEventListener('paste', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    let html = clipboard.getData('text/html');
    if (!html) {
      const text = document.createElement('span');
      text.textContent = clipboard.getData('text/plain');
      html = text.innerHTML.replace(/\r\n?|\n/g, '<br>');
    }
    if (html) send('paste', { html });
  }, true);
  document.addEventListener('drop', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  field.addEventListener('click', event => {
    if (event.target.closest('a')) event.preventDefault();
  }, true);
  field.addEventListener('input', report);
  editor.events.on('change afterCommand', report);

  window.addEventListener('message', event => {
    const data = event.data;
    if (event.source !== window.parent || event.origin !== parentOrigin || data?.channel !== channel) return;
    if (data.type === 'comments') {
      comments = data.comments;
      highlightComments();
      return;
    }
    if (data.type === 'jump') return jumpTo(data.anchor);
    if (typeof data.html !== 'string') return;
    if (data.type === 'focus') {
      editor.s.focus();
      field.focus({ preventScroll: true });
      if (data.html === 'append') {
        let paragraph = field.querySelector('p:last-child');
        if (!paragraph || paragraph.textContent.trim()) {
          paragraph = document.createElement('p');
          paragraph.append(document.createElement('br'));
          field.append(paragraph);
        }
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        range.collapse(true);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } else if (data.type === 'set') {
      setting = true;
      try {
        editor.value = data.html;
        lastHtml = editor.value;
        highlightComments();
      } finally {
        setting = false;
      }
      send('loaded');
    } else if (data.type === 'insert' && data.html) {
      editor.s.focus();
      editor.s.insertHTML(data.html);
      report();
    }
  });
  send('ready');
}());
