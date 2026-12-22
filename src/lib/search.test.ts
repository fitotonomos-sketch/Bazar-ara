import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isWithinOneEdit,
  normalizeSearchText,
  searchProducts,
  tokenizeSearchQuery,
} from './search';
import type { Product } from '../types';

const makeProduct = (partial: Partial<Product>): Product => ({
  id: 'prod-1',
  storeId: 'store-1',
  storeName: 'دیجی‌تک سنتر',
  title: 'گوشی هوشمند سامسونگ ۲۵۶ گیگابایت',
  slug: 'samsung-phone',
  category: 'کالای دیجیتال',
  brand: 'Samsung',
  price: 25000000,
  stock: 10,
  imageUrl: '/images/prod_smartphone_flagship_1797705702412.jpg',
  description: 'گوشی پرچم‌دار با دوربین حرفه‌ای و باتری قوی',
  status: 'published',
  featured: true,
  rating: 4.8,
  ownerUid: 'owner-1',
  ...partial,
});

test('normalizeSearchText normalizes Arabic letters, digits, ZWNJ, and diacritics', () => {
  assert.equal(normalizeSearchText('كالاى ديجيتال ٢٥٦'), 'کالای دیجیتال 256');
  assert.equal(normalizeSearchText('گوشی\u200cهوشمند'), 'گوشی هوشمند');
  assert.equal(normalizeSearchText('آیفون ۱۶ پرو'), 'ایفون 16 پرو');
  assert.equal(normalizeSearchText('قَهْوَة'), 'قهوه');
});

test('tokenizeSearchQuery deduplicates tokens cleanly', () => {
  assert.deepEqual(tokenizeSearchQuery('گوشی  گوشی   سامسونگ'), ['گوشی', 'سامسونگ']);
  assert.deepEqual(tokenizeSearchQuery('   '), []);
});

test('isWithinOneEdit allows single typo or adjacent transposition on >=4 char words', () => {
  assert.equal(isWithinOneEdit('samsung', 'samsng'), true);
  assert.equal(isWithinOneEdit('samsung', 'smasung'), true);
  assert.equal(isWithinOneEdit('iphone', 'iphxne'), true);
  assert.equal(isWithinOneEdit('iphone', 'galaxy'), false);
  assert.equal(isWithinOneEdit('abc', 'abd'), false);
});

test('searchProducts matches Arabic query variants, Persian digits, and ranks title hits higher', () => {
  const catalog: Product[] = [
    makeProduct({ id: 'p-desc', title: 'کیف لپ‌تاپ', description: 'مناسب حمل گوشی سامسونگ و لوازم جانبی', featured: false }),
    makeProduct({ id: 'p-title', title: 'گوشی هوشمند سامسونگ ۲۵۶ گیگابایت', brand: 'Samsung', featured: true }),
    makeProduct({ id: 'p-coffee', title: 'اسپرسوساز خانگی استیل', category: 'خانه و آشپزخانه', brand: 'DeLonghi', description: 'قهوه‌ساز فشار ۱۵ بار' }),
  ];

  const arabicResults = searchProducts(catalog, 'گوشي ٢٥٦');
  assert.equal(arabicResults.length, 1);
  assert.equal(arabicResults[0].id, 'p-title');

  const ranked = searchProducts(catalog, 'سامسونگ');
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'p-title');

  const typoResults = searchProducts(catalog, 'samsng');
  assert.equal(typoResults[0].id, 'p-title');
});
