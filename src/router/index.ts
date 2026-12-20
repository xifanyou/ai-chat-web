import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  {
    path: '/',
    redirect: '/chat-list'
  },
  {
    path: '/chat-list',
    name: 'ChatList',
    component: () => import('../views/ChatList.vue')
  },
  {
    path: '/chat/:sessionId',
    name: 'ChatDetail',
    component: () => import('../views/ChatDetail.vue')
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/chat-list'
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
