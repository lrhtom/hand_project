import { createApp } from 'vue'
import 'element-plus/dist/index.css'
import './style.css'
import { i18n } from './i18n/index.js'
import router from './router/index.js'
import StudentLayout from './StudentLayout.vue'

createApp(StudentLayout).use(i18n).use(router).mount('#app')
