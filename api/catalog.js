// Public: price and stock changes made in the owner app.
const store = require('./_store');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try { return res.status(200).json(await store.catalog()) } catch (e) { console.error('catalog', e.message); return res.status(200).json({}) }
};
