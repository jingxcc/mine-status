// Keep the panel outside Vue and let taps pass through to the page.
const panel = document.createElement('pre')
panel.style.cssText = `
  position:fixed; bottom:0; left:0; right:0; z-index:2147483647;
  margin:0; padding:8px 10px calc(8px + env(safe-area-inset-bottom));
  background:#111e; color:white; font:12px/1.4 monospace;
  white-space:pre-wrap; overflow-wrap:anywhere; pointer-events:none;
`
document.body.append(panel)

const support = [
  '安全環境 ' + window.isSecureContext,
  'UUID ' + typeof crypto.randomUUID,
  'showModal ' + typeof document.createElement('dialog').showModal
].join(' | ')
const events = []
let error = ''
function log(message) {
  events.push(message)
  if (events.length > 5) events.shift()
  panel.textContent = [support, ...events, error].filter(Boolean).join('\n')
}

function report(reason) {
  error = '錯誤 ' + String(reason).slice(0, 180)
  log('執行失敗')
}
window.addEventListener('error', event => report(event.message))
window.addEventListener('unhandledrejection', event => report(event.reason))

function status() {
  const dialog = document.querySelector('dialog')
  if (!dialog) return '沒有 dialog'
  const rect = dialog.getBoundingClientRect()
  return 'dialog open=' + dialog.open + ' ' + Math.round(rect.width) + '×' + Math.round(rect.height)
}

for (const type of ['pointerdown', 'click']) {
  document.addEventListener(type, event => {
    const target = event.target.closest('button') || event.target
    log(type + ' ' + target.tagName + ' ' + (target.getAttribute('class') || ''))
    if (type === 'click') setTimeout(() => log(status()), 250)
  }, true)
}

new MutationObserver(records => {
  for (const record of records) {
    if (record.attributeName === 'open') log('dialog open 屬性變更')
    for (const node of record.addedNodes) {
      if (node.nodeName === 'DIALOG') log('掛載 ' + status())
    }
    for (const node of record.removedNodes) {
      if (node.nodeName === 'DIALOG') log('移除 dialog')
    }
  }
}).observe(document.querySelector('#app'), {
  subtree: true, childList: true, attributeFilter: ['open']
})
log('請先點右上角設定')
