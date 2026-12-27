import { createApp } from 'vue'
import App from './App.vue'
import '@fontsource/fredoka/latin-600.css'
import './style.css'

createApp(App).mount('#app')

if (import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1') {
  import('./modalDebug.js')
}
