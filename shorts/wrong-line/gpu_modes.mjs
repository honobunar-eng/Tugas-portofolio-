// Chromium launch recipes for a headless NVIDIA GPU (Colab T4), tried in order by gpu_probe.mjs. 'cpu' is the SwiftShader fallback.
const base = ['--ignore-gpu-blocklist', '--enable-gpu', '--no-sandbox', '--disable-dev-shm-usage'];
const egl = ['--use-gl=angle', '--use-angle=gl-egl'];
const vk = ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE', '--disable-vulkan-surface'];
export const MODES = {
  egl: [...egl, ...base],
  vulkan: [...vk, ...base],
  egl_inproc: [...egl, ...base, '--disable-gpu-sandbox', '--in-process-gpu'],       // containers often block the separate GPU process
  vulkan_inproc: [...vk, ...base, '--disable-gpu-sandbox', '--in-process-gpu'],
  nativeegl: ['--use-gl=egl', ...base, '--disable-gpu-sandbox'],
  cpu: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
};
export const ORDER = ['egl', 'vulkan', 'egl_inproc', 'vulkan_inproc', 'nativeegl'];
export const isSoftware = r => /swiftshader|llvmpipe|software|softpipe/i.test(r || '');
// vendor files make EGL/Vulkan find the NVIDIA driver even when the container did not register it
const env = { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json', __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/10_nvidia.json', NVIDIA_DRIVER_CAPABILITIES: 'all' };
// the full new-headless Chromium build (the headless shell has no GPU path)
export const launchOpts = mode => ({ channel: 'chromium', args: MODES[mode], env });
