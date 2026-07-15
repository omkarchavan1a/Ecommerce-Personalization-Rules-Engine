/**
 * Preset customer journeys for the Event Stream Simulator.
 *
 * Each preset defines a sequence of events with their associated delays,
 * simulating a realistic shopper session.  Add new presets here and they
 * will automatically appear in the dropdown.
 */

import type { PresetJourney } from '../types';

export const PRESET_JOURNEYS: PresetJourney[] = [
  {
    id: 'price-sensitive-shopper',
    name: 'The Price Sensitive Shopper',
    description: 'Browses a few items, then hunts for coupons before deciding',
    icon: '🏷️',
    events: [
      { type: 'page_view', payload: { page: '/category/electronics' } },
      { type: 'page_view', payload: { page: '/product/laptop-123' } },
      { type: 'compare_spec', payload: { productA: 'laptop-123', productB: 'laptop-456' } },
      { type: 'page_view', payload: { page: '/promotions' } },
      { type: 'apply_coupon', payload: { code: 'SAVE10' } },
      { type: 'page_view', payload: { page: '/product/laptop-123' } },
      { type: 'apply_coupon', payload: { code: 'EXTRA5' } },
      { type: 'add_to_cart', payload: { sku: 'laptop-123', qty: '1' } },
      { type: 'idle_timeout', payload: { duration: '300s' } },
    ],
    delays: [0, 2000, 4000, 6000, 8000, 11000, 13000, 16000, 18000],
  },
  {
    id: 'hesitant-buyer',
    name: 'The Hesitant Buyer',
    description: 'Lots of browsing and comparing, but can\'t pull the trigger',
    icon: '⚖️',
    events: [
      { type: 'page_view', payload: { page: '/category/phones' } },
      { type: 'page_view', payload: { page: '/product/phone-a' } },
      { type: 'page_view', payload: { page: '/product/phone-b' } },
      { type: 'compare_spec', payload: { productA: 'phone-a', productB: 'phone-b' } },
      { type: 'page_view', payload: { page: '/product/phone-a' } },
      { type: 'compare_spec', payload: { productA: 'phone-a', productB: 'phone-c' } },
      { type: 'page_view', payload: { page: '/reviews' } },
      { type: 'compare_spec', payload: { productA: 'phone-b', productB: 'phone-c' } },
      { type: 'add_to_cart', payload: { sku: 'phone-a', qty: '1' } },
      { type: 'idle_timeout', payload: { duration: '600s' } },
    ],
    delays: [0, 1500, 3000, 4500, 6000, 7500, 9000, 10500, 12000, 14000],
  },
  {
    id: 'impulse-buyer',
    name: 'The Impulse Buyer',
    description: 'Quick browse, instant cart, immediate checkout',
    icon: '⚡',
    events: [
      { type: 'page_view', payload: { page: '/category/accessories' } },
      { type: 'page_view', payload: { page: '/product/headphones-x' } },
      { type: 'add_to_cart', payload: { sku: 'headphones-x', qty: '1' } },
      { type: 'checkout_success', payload: { orderId: 'ORD-9876', total: '79.99' } },
    ],
    delays: [0, 1000, 2000, 3000],
  },
  {
    id: 'loyal-vip',
    name: 'The Loyal VIP',
    description: 'Repeat customer — quick purchase without hesitation',
    icon: '⭐',
    events: [
      { type: 'checkout_success', payload: { orderId: 'ORD-1234', total: '249.99' } },
      { type: 'page_view', payload: { page: '/category/new-arrivals' } },
      { type: 'page_view', payload: { page: '/product/new-shoe-2026' } },
      { type: 'add_to_cart', payload: { sku: 'new-shoe-2026', qty: '1' } },
      { type: 'checkout_success', payload: { orderId: 'ORD-1235', total: '129.99' } },
    ],
    delays: [0, 5000, 6000, 7000, 8000],
  },
  {
    id: 'serial-comparer',
    name: 'The Serial Comparer',
    description: 'Heavy compare_spec usage across multiple products',
    icon: '📊',
    events: [
      { type: 'page_view', payload: { page: '/category/cameras' } },
      { type: 'page_view', payload: { page: '/product/cam-a' } },
      { type: 'compare_spec', payload: { productA: 'cam-a', productB: 'cam-b' } },
      { type: 'page_view', payload: { page: '/product/cam-b' } },
      { type: 'compare_spec', payload: { productA: 'cam-a', productB: 'cam-c' } },
      { type: 'compare_spec', payload: { productA: 'cam-b', productB: 'cam-c' } },
      { type: 'page_view', payload: { page: '/product/cam-a' } },
      { type: 'compare_spec', payload: { productA: 'cam-d', productB: 'cam-e' } },
    ],
    delays: [0, 2000, 3500, 5000, 6500, 8000, 9500, 11000],
  },
];
