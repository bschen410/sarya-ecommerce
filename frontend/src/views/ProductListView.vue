<script setup>
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'
import ProductCard from '@/components/ProductCard.vue'
import { ref, computed } from 'vue'
import { categories } from '@/mocks/categories'

const brands = ['ASUS', 'MSI', 'GIGABYTE']
const selectedBrands = ref([])
const visibleProducts = computed(() => {
	const list = products.filter(
		(p) => {
      const matachBrand = selectedBrands.value.length === 0 || selectedBrands.value.includes(p.brand)
      const matchCategory = !route.query.category || p.category === route.query.category
      return matachBrand && matchCategory
  })
	if (sort.value === 'asc') list.sort((a, b) => finalPrice(a) - finalPrice(b))
	else if (sort.value === 'desc') list.sort((a, b) => finalPrice(b) - finalPrice(a))
	return list
})
const sort = ref('default')
const finalPrice = (p) => p.salePrice ?? p.price
const route = useRoute()
const title = computed(() => {
  const found = categories.find((c) => c.code === route.query.category)
  return found ? found.name : '全部商品'
})
</script>

<template>
	<section class="mx-auto max-w-[1200px] p-4">
		<h1>{{ title }}</h1>
		<p>共 {{ visibleProducts.length }} 項商品</p>
		<p>
			分類：{{ route.query.category || '全部' }}<template v-if="route.query.q">，關鍵字：{{ route.query.q }}</template>
		</p>
		<label v-for="b in brands" :key="b" class="mr-4">
			<input type="checkbox" :value="b" v-model="selectedBrands" />
			{{ b }}
		</label>
		<div class="my-3">
			<button type="button" class="mr-3" :class="{ 'font-bold': sort === 'default' }"
				@click="sort = 'default'">預設</button>
			<button type="button" class="mr-3" :class="{ 'font-bold': sort === 'asc' }" @click="sort = 'asc'">價格低到高</button>
			<button type="button" class="mr-3" :class="{ 'font-bold': sort === 'desc' }" @click="sort = 'desc'">價格高到低</button>
		</div>
		<ul class="grid grid-cols-3 gap-4">
			<li v-for="p in visibleProducts" :key="p.productid">
				<ProductCard :product="p" />
			</li>
		</ul>
	</section>
</template>