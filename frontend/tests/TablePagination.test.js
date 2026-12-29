import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'

describe('TablePagination 與 usePagination', () => {
  it('可顯示筆數區間、切換頁碼與每頁顯示筆數', async () => {
    const items = ref(Array.from({ length: 45 }, (_, i) => ({ id: i + 1 })))

    const Harness = defineComponent({
      components: { TablePagination },
      setup() {
        const pager = usePagination(items, { defaultPageSize: 10 })
        return { pager }
      },
      template: `
        <div>
          <ul>
            <li v-for="item in pager.paginatedItems.value" :key="item.id">row-{{ item.id }}</li>
          </ul>
          <TablePagination
            v-model:page="pager.page.value"
            v-model:page-size="pager.pageSize.value"
            :total="pager.total.value"
          />
        </div>
      `,
    })

    const wrapper = mount(Harness)
    expect(wrapper.findAll('li')).toHaveLength(10)
    expect(wrapper.text()).toContain('顯示第 1–10 筆，共 45 筆')

    // 切換到第 2 頁
    await wrapper.findAll('button').find((b) => b.text() === '2').trigger('click')
    expect(wrapper.findAll('li')[0].text()).toBe('row-11')
    expect(wrapper.text()).toContain('顯示第 11–20 筆，共 45 筆')

    // 更改每頁筆數為 20 筆，自動回到第 1 頁
    await wrapper.find('select[aria-label="每頁顯示筆數"]').setValue('20')
    expect(wrapper.findAll('li')).toHaveLength(20)
    expect(wrapper.findAll('li')[0].text()).toBe('row-1')
    expect(wrapper.text()).toContain('顯示第 1–20 筆，共 45 筆')

    // 跳到最後一頁（第 3 頁，應有 5 筆）
    await wrapper.findAll('button').find((b) => b.text() === '3').trigger('click')
    expect(wrapper.findAll('li')).toHaveLength(5)
    expect(wrapper.text()).toContain('顯示第 41–45 筆，共 45 筆')

    // 若資料筆數縮減，自動修正頁碼避免停在空白頁
    items.value = items.value.slice(0, 15)
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('li')).toHaveLength(15)
    expect(wrapper.text()).toContain('顯示第 1–15 筆，共 15 筆')
  })
})
