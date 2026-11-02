import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WHATSAPP_PHONE_NUMBER,
  getPageNameFromPath,
  buildWhatsAppLink,
} from '../src/lib/utils/whatsapp.ts';

test('WHATSAPP_PHONE_NUMBER is exactly 923129980707', () => {
  assert.equal(WHATSAPP_PHONE_NUMBER, '923129980707');
});

test('getPageNameFromPath maps known routes correctly', () => {
  assert.equal(getPageNameFromPath('/'), 'Home');
  assert.equal(getPageNameFromPath('/contact'), 'Contact Us');
  assert.equal(getPageNameFromPath('/our-plans'), 'Our Plans');
  assert.equal(getPageNameFromPath('/map'), 'Master Plan Map');
  assert.equal(getPageNameFromPath('/events-and-media'), 'Events & Media');
  assert.equal(getPageNameFromPath('/society-members/dashboard'), 'Member Dashboard');
});

test('buildWhatsAppLink builds correct URL with default Home page message', () => {
  const url = buildWhatsAppLink();
  const expectedMsg = 'Assalam o Alaikum! I am visiting the Prime View Cooperative Housing Society website (Home) and would like more information.';
  assert.equal(url, `https://wa.me/923129980707?text=${encodeURIComponent(expectedMsg)}`);
});

test('buildWhatsAppLink builds correct URL with specific page name', () => {
  const url = buildWhatsAppLink({ pageName: 'Payment Plan' });
  const expectedMsg = 'Assalam o Alaikum! I am visiting the Prime View Cooperative Housing Society website (Payment Plan) and would like more information.';
  assert.equal(url, `https://wa.me/923129980707?text=${encodeURIComponent(expectedMsg)}`);
});

test('buildWhatsAppLink includes context when provided (e.g. plot or plan card)', () => {
  const url = buildWhatsAppLink({ pageName: 'Our Plans', context: '05 Marla Residential Plot' });
  const expectedMsg = 'Assalam o Alaikum! I am visiting the Prime View Cooperative Housing Society website (Our Plans - 05 Marla Residential Plot) and would like more information.';
  assert.equal(url, `https://wa.me/923129980707?text=${encodeURIComponent(expectedMsg)}`);
});
