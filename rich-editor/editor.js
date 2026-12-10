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

  let setting = false;
  let lastHtml = editor.value;
  function report() {
    if (setting) return;
    const html = editor.value;
    if (html !== lastHtml) send('change', { html });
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
    if (event.source !== window.parent || event.origin !== parentOrigin || data?.channel !== channel || typeof data.html !== 'string') return;
    if (data.type === 'set') {
      setting = true;
      try {
        editor.value = data.html;
        lastHtml = editor.value;
      } finally {
        setting = false;
      }
    } else if (data.type === 'insert' && data.html) {
      editor.s.focus();
      editor.s.insertHTML(data.html);
      report();
    }
  });
  send('ready');
}());
