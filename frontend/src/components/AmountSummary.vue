<script setup>
import { money } from '@/utils/price'

// 金額明細，結帳與完成訂單共用；amounts 為試算或訂單的回傳內容
defineProps({
  amounts: { type: Object, required: true },
})
const minus = (amount) => `− ${money(amount)}`
</script>

<template>
  <dl class="space-y-3 text-sm">
    <div class="flex justify-between gap-3"><dt>商品小計</dt><dd>{{ money(amounts.items_total) }}</dd></div>
    <div class="flex justify-between gap-3"><dt>折扣</dt><dd class="text-sale">{{ minus(amounts.seasonal_discount) }}</dd></div>
    <div class="flex justify-between gap-3"><dt>沙幣折抵</dt><dd class="text-sale">{{ minus(amounts.coin_used) }}</dd></div>
    <div class="flex justify-between gap-3"><dt>運費</dt><dd>{{ amounts.shipping_fee ? money(amounts.shipping_fee) : '免運' }}</dd></div>
    <div class="flex justify-between gap-3"><dt>稅額（5%）</dt><dd>{{ money(amounts.tax) }}</dd></div>
    <div class="flex items-center justify-between gap-3 border-t border-line pt-4 font-bold">
      <dt class="text-base">應付總額</dt><dd class="text-2xl">{{ money(amounts.total) }}</dd>
    </div>
  </dl>
</template>
