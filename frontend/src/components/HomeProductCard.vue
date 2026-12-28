<script setup>
import { computed } from 'vue'
import { discountLabel, money } from '@/utils/price'
import { stockStatus } from '@/utils/stock'
import { categoryIcon } from '@/utils/categoryIcons'
import plusIcon from '@/assets/home/icon-plus.svg'

const props = defineProps({
  product: { type: Object, required: true },
  badge: { type: String, default: 'sale' }, // 'sale' | 'new'
  busy: { type: Boolean, default: false },
  added: { type: Boolean, default: false },
})

const emit = defineEmits(['add'])

const discount = computed(() =>
  props.product.salePrice ? discountLabel(props.product.price, props.product.salePrice) : null,
)
const stock = computed(() => stockStatus(props.product.availableQty))
const canAdd = computed(() => props.product.availableQty > 0 && !props.busy)
const fallbackIcon = computed(() => categoryIcon(props.product.category))

function handleAdd() {
  if (!canAdd.value) return
  emit('add', props.product)
}
</script>

<template>
  <article
    class="group flex h-full flex-col overflow-hidden rounded-[10px] border border-[#dfe4e9] bg-white transition-colors hover:border-line-strong"
  >
    <RouterLink
      :to="{ name: 'product-detail', params: { id: product.productid } }"
      class="relative flex aspect-[4/3] items-center justify-center bg-[#eef1f4]"
    >
      <img
        v-if="product.image"
        :src="product.image"
        :alt="product.name"
        class="h-full w-full object-contain p-4"
      />
      <img
        v-else
        :src="fallbackIcon"
        alt=""
        class="h-[84px] w-[84px] object-contain"
        aria-hidden="true"
      />

      <span
        v-if="badge === 'new'"
        class="absolute top-3 left-3 rounded bg-[#e4eaef] px-2 py-0.5 text-xs font-medium text-primary"
      >
        新品
      </span>
      <span
        v-else-if="product.salePrice"
        class="absolute top-3 left-3 rounded bg-[#f3e9e6] px-2 py-0.5 text-xs font-medium text-[#a2685c]"
      >
        {{ discount }} 折
      </span>
      <span
        v-else-if="product.isBogo"
        class="absolute top-3 left-3 rounded bg-[#f3e9e6] px-2 py-0.5 text-xs font-medium text-[#a2685c]"
      >
        買一送一
      </span>
    </RouterLink>

    <div class="flex flex-1 flex-col p-4">
      <RouterLink :to="{ name: 'product-detail', params: { id: product.productid } }">
        <p class="text-xs tracking-[0.5px] text-muted">{{ product.brand }}</p>
        <h3
          class="mt-1.5 line-clamp-2 min-h-[2.6rem] text-sm leading-[1.45] font-medium text-[#1d262e] group-hover:text-primary"
          :title="product.name"
        >
          {{ product.name }}
        </h3>
      </RouterLink>

      <div class="mt-auto flex items-end justify-between gap-2 pt-4">
        <div class="flex min-h-[39px] flex-col justify-end">
          <template v-if="product.salePrice">
            <p class="text-[17px] leading-[1.3] font-semibold text-[#a2685c]">
              {{ money(product.salePrice) }}
            </p>
            <p class="text-[13px] leading-[1.3] text-muted line-through">
              {{ money(product.price) }}
            </p>
          </template>
          <p v-else class="text-[17px] leading-[1.3] font-semibold text-[#1d262e]">
            {{ money(product.price) }}
          </p>
        </div>

        <button
          type="button"
          class="flex size-[34px] shrink-0 items-center justify-center rounded-full border transition-colors"
          :class="
            added
              ? 'border-stock bg-stock text-white'
              : canAdd
                ? 'cursor-pointer border-line-strong bg-white hover:border-ink hover:bg-page'
                : 'cursor-not-allowed border-line bg-white opacity-40'
          "
          :disabled="!canAdd"
          :aria-label="`加入購物車：${product.name}`"
          @click="handleAdd"
        >
          <span v-if="added" class="text-xs font-bold" aria-hidden="true">✓</span>
          <img v-else :src="plusIcon" alt="" class="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>

      <p class="mt-2 text-xs" :class="stock.textClass">{{ stock.label }}</p>
    </div>
  </article>
</template>
