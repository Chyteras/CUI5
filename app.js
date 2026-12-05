if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(() => console.log('SW 注册成功'))
      .catch((err) => console.log('SW 注册失败', err));
  });
}