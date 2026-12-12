<script setup>
defineProps({ size: { type: Number, default: 14 } });
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M5.5 7l.9 11.2A2 2 0 0 0 8.4 20h7.2a2 2 0 0 0 2-1.8L18.5 7" />
    <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
</template>
