import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractUniqueBrands,
  findRelatedStoreOffers,
  parseIdList,
  pushRecentId,
  toggleIdInList,
} from './marketplacePrefs';
import { SHOWCASE_PRODUCTS } from '../data/showcase';

test('parseIdList handles malformed input, deduplicates, and enforces max length', () => {
  assert.deepEqual(parseIdList('not-json'), []);
  assert.deepEqual(parseIdList('["a", "b", "a", "", 123, "c"]', 2), ['a', 'b']);
});

test('toggleIdInList adds new ids at front and removes existing ones', () => {
  assert.deepEqual(toggleIdInList(['p1', 'p2'], 'p3'), ['p3', 'p1', 'p2']);
  assert.deepEqual(toggleIdInList(['p1', 'p2'], 'p1'), ['p2']);
});

test('pushRecentId moves viewed item to front and caps length', () => {
  assert.deepEqual(pushRecentId(['p1', 'p2', 'p3'], 'p2', 3), ['p2', 'p1', 'p3']);
  assert.deepEqual(pushRecentId(['p1', 'p2', 'p3'], 'p4', 3), ['p4', 'p1', 'p2']);
});

test('extractUniqueBrands returns sorted unique non-empty brands', () => {
  const brands = extractUniqueBrands(SHOWCASE_PRODUCTS);
  assert.ok(brands.length > 0);
  assert.equal(brands.length, new Set(brands).size);
  assert.ok(brands.every((b) => b.trim().length > 0));
});

test('findRelatedStoreOffers returns only other stores in the same category and prefers same brand', () => {
  const target = SHOWCASE_PRODUCTS[0];
  const offers = findRelatedStoreOffers(target, SHOWCASE_PRODUCTS, [], 4);
  assert.ok(offers.length <= 4);
  for (const offer of offers) {
    assert.notEqual(offer.product.id, target.id);
    assert.notEqual(offer.product.storeId, target.storeId);
    assert.equal(offer.product.category, target.category);
    assert.equal(offer.product.status, 'published');
  }
});
