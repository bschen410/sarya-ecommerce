import cpuIcon from '@/assets/home/cat-cpu.svg'
import motherboardIcon from '@/assets/home/cat-motherboard.svg'
import memoryIcon from '@/assets/home/cat-memory.svg'
import gpuIcon from '@/assets/home/cat-gpu.svg'
import storageIcon from '@/assets/home/cat-storage.svg'
import psuIcon from '@/assets/home/cat-psu.svg'
import caseIcon from '@/assets/home/cat-case.svg'
import coolerIcon from '@/assets/home/cat-cooler.svg'
import fanIcon from '@/assets/home/cat-fan.svg'
import monitorIcon from '@/assets/home/cat-monitor.svg'
import keyboardIcon from '@/assets/home/cat-keyboard.svg'
import mouseIcon from '@/assets/home/cat-mouse.svg'
import laptopIcon from '@/assets/home/cat-laptop.svg'

export const CATEGORY_ICONS = {
  cpu: cpuIcon,
  motherboard: motherboardIcon,
  memory: memoryIcon,
  gpu: gpuIcon,
  storage: storageIcon,
  ssd: storageIcon,
  hdd: storageIcon,
  psu: psuIcon,
  case: caseIcon,
  cooler: coolerIcon,
  fan: fanIcon,
  monitor: monitorIcon,
  keyboard: keyboardIcon,
  mouse: mouseIcon,
  laptop: laptopIcon,
}

export function categoryIcon(code) {
  return CATEGORY_ICONS[code] ?? cpuIcon
}
