function filterAssets(assets, status) {
  if (status === 'Todos') return assets;
  return assets.filter((asset) => asset.estado === status);
}

if (typeof window !== 'undefined') {
  window.filterAssets = filterAssets;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = filterAssets;
}