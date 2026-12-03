<script setup>
defineProps({
  product: { type: Object, required: true },
})
</script>

<template>
  <article>
    <p>{{ product.brand }}</p>
    <p>{{ product.name }}</p>
    <p>{{ product.price.toLocaleString() }}</p>
  </article>
</template>