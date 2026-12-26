import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import QuantityStepper from '@/components/QuantityStepper.vue'

// 模擬父元件的 v-model：元件送出 update:modelValue 時，把新值寫回 modelValue
function setup(props) {
  const wrapper = mount(QuantityStepper, {
    props: { ...props, 'onUpdate:modelValue': (value) => wrapper.setProps({ modelValue: value }) },
  })
  return wrapper
}

describe('QuantityStepper', () => {
  it('按 + / − 增減數量，到上下限時按鈕停用', async () => {
    const w = setup({ modelValue: 1, max: 2 })
    const [minus, plus] = w.findAll('button')
    expect(minus.attributes('disabled')).toBeDefined()
    await plus.trigger('click')
    expect(w.props('modelValue')).toBe(2)
    expect(plus.attributes('disabled')).toBeDefined()
    await minus.trigger('click')
    expect(w.props('modelValue')).toBe(1)
  })

  it('手動輸入超過上限時修正為上限', async () => {
    const w = setup({ modelValue: 1, max: 5 })
    await w.find('input').setValue('999')
    expect(w.props('modelValue')).toBe(5)
    expect(w.find('input').element.value).toBe('5')
  })

  it('輸入小數取整數、輸入非數字回到下限', async () => {
    const w = setup({ modelValue: 3, max: 5 })
    await w.find('input').setValue('2.7')
    expect(w.props('modelValue')).toBe(2)
    await w.find('input').setValue('')
    expect(w.props('modelValue')).toBe(1)
  })
})
