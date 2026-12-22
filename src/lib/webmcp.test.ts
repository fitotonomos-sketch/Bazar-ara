import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublicWebMcpTools } from './webmcp';
import { DEFAULT_SITE_SETTINGS, SHOWCASE_PRODUCTS, SHOWCASE_STORES } from '../data/showcase';

test('buildPublicWebMcpTools exposes only safe read-only public marketplace tools', async () => {
  const tools = buildPublicWebMcpTools(() => ({
    products: SHOWCASE_PRODUCTS,
    stores: SHOWCASE_STORES,
    siteSettings: DEFAULT_SITE_SETTINGS,
  }));

  const names = tools.map((t) => t.name);
  assert.deepEqual(names, [
    'search_products',
    'get_product_details',
    'list_stores',
    'list_categories',
    'compare_products',
    'get_shipping_policy',
    'get_public_faq',
  ]);

  // Never expose admin, vendor, or private order mutation tools
  assert.ok(!names.some((n) => /admin|delete|order|payment|vendor_secret/i.test(n)));

  const searchTool = tools.find((t) => t.name === 'search_products')!;
  const searchRes = await searchTool.execute({ query: 'گوشی', limit: 3 });
  assert.ok(Number(searchRes.totalMatches) >= 1);
  assert.ok(Array.isArray(searchRes.products));

  const detailsTool = tools.find((t) => t.name === 'get_product_details')!;
  const firstId = SHOWCASE_PRODUCTS[0].id;
  const detailsRes = await detailsTool.execute({ productId: firstId });
  assert.equal(detailsRes.found, true);

  const policyTool = tools.find((t) => t.name === 'get_shipping_policy')!;
  const policyRes = await policyTool.execute({});
  assert.equal(typeof policyRes.freeShippingThresholdToman, 'number');

  const faqTool = tools.find((t) => t.name === 'get_public_faq')!;
  const faqRes = await faqTool.execute({});
  const faqs = faqRes.faqs as Array<{ question: string; answer: string }>;
  assert.ok(Array.isArray(faqs) && faqs.length > 0);
  assert.ok(faqs[0].question.length > 0 && faqs[0].answer.length > 0);
});
