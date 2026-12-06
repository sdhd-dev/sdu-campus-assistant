import { test, expect } from '@playwright/test';

async function fixture(page) {
  const requests = [];
  let attempts = 0;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    let data = {}, status = 200;
    if (path.endsWith('/me/')) data = { email: 'chat-viewer@example.invalid', csrf_token: 'fixture' };
    if (path.endsWith('/catalog/')) data = { barrels: [], places: [], quick_places: [] };
    if (path.endsWith('/chat/')) {
      const body = route.request().postDataJSON(); requests.push(body);
      data = { status: 'answered', reply: '**SSC**\nЧасы работы: 09:00–18:00.\nПочта: ssc@example.invalid', context: { type: 'place', id: 11 },
        results: [{ id: 11, type: 'place', is_service: true, code: 'student-service-center', name: 'Student Service Center' }],
        navigation_targets: [{ type: 'place', id: 11, label: 'Student Service Center' }], sources: [{ id: 1, title: 'SDU FAQ fixture', url: 'https://sdu.edu.kz/faq/' }] };
      if (body.message === 'long') data = { ...data, reply: 'Начало длинного ответа.\n' + 'Информация о кампусе.\n'.repeat(100) + 'Конец длинного ответа.' };
      if (body.message === 'second') { await new Promise(resolve => setTimeout(resolve, 650)); data.reply = 'Второй ответ.'; }
      if (body.message === 'teacher') data = { status: 'clarification', reply: 'Выберите преподавателя.', context: null,
        results: [{ type: 'person', id: 41, name: 'First Teacher Fixture', offices: [{ source_room: 'I308' }] }, { type: 'person', id: 42, name: 'Second Teacher Fixture', offices: [{ source_room: 'F107' }] }], navigation_targets: [] };
      if (body.selection) data = { status: 'answered', reply: 'First Teacher Fixture — I308.', context: { type: 'person', id: 41 },
        results: [{ type: 'person', id: 41, name: 'First Teacher Fixture', offices: [{ source_room: 'I308' }] }], navigation_targets: [{ type: 'room', id: 71, label: 'First Teacher Fixture — I308' }] };
      if (body.message === 'retry' && attempts++ === 0 || body.message === 'edit') { status = 503; data = { detail: 'Временная ошибка тестового ответа.' }; }
    }
    await route.fulfill({ status, json: data });
  });
  return requests;
}
async function ask(page, text) {
  await page.getByRole('textbox', { name: 'Ваш вопрос' }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
}
async function checkComposer(page, bottom = page.viewportSize().height) {
  const field = await page.getByRole('textbox', { name: 'Ваш вопрос' }).boundingBox();
  const send = await page.getByRole('button', { name: 'Отправить', exact: true }).boundingBox();
  expect(field.y).toBeGreaterThan(0); expect(field.y + field.height).toBeLessThanOrEqual(bottom);
  expect(send.height).toBeGreaterThanOrEqual(44); expect(send.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2)).toBe(true);
}

test('chat composer supports multiline questions, service actions and a smaller keyboard viewport', async ({ page }) => {
  const requests = await fixture(page); await page.goto('/#chat');
  await expect(page.getByRole('heading', { name: 'Чем помочь?' })).toBeVisible();
  await expect(page.locator('.chat-examples button')).toHaveCount(3); await checkComposer(page);
  await page.screenshot({ path: `.local/playwright/chat-welcome-${page.viewportSize().width}.png` });
  const field = page.getByRole('textbox', { name: 'Ваш вопрос' });
  await field.fill('Часы работы SSC?');
  if (page.viewportSize().width <= 900) {
    // Simulate the visual viewport shrinking under an on-screen keyboard.
    await page.evaluate(() => { Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 560 }); window.visualViewport.dispatchEvent(new Event('resize')); });
    await expect(page.locator('.campus-app-chat')).toHaveClass(/is-keyboard-open/);
    await checkComposer(page, 560); await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeHidden();
    await field.press('Enter'); await expect(field).toHaveValue('Часы работы SSC?\n');
    expect(requests).toHaveLength(0);
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
  } else {
    await field.press('Shift+Enter'); await field.press('End'); await field.type('Контакты?');
    await expect(field).toHaveValue('Часы работы SSC?\nКонтакты?'); await field.press('Enter');
  }
  const answer = page.locator('.chat-message-assistant').last(); await expect(answer).toContainText('09:00–18:00');
  await expect(answer.locator('strong').first()).toHaveText('SSC');
  await expect(answer.getByRole('link', { name: 'ssc@example.invalid' })).toHaveAttribute('href', 'mailto:ssc@example.invalid');
  await expect(answer.getByRole('link', { name: 'Открыть сервис' })).toHaveAttribute('href', '#services?slug=student-service-center');
  await expect(answer.getByRole('link', { name: /Построить маршрут: Student Service Center/ })).toHaveAttribute('href', /type=place&id=11&navigate=1/);
  await answer.locator('.chat-sources summary').click(); await expect(answer.getByRole('link', { name: 'SDU FAQ fixture ↗' })).toHaveAttribute('href', 'https://sdu.edu.kz/faq/');
  await expect(page.getByRole('button', { name: 'Как связаться?', exact: true })).toBeVisible();
  if (page.viewportSize().width <= 900) await expect(field).not.toBeFocused();
  await checkComposer(page); await page.screenshot({ path: `.local/playwright/chat-answer-${page.viewportSize().width}.png` });
});

test('long answers start at the top and new replies do not interrupt reading older messages', async ({ page }) => {
  await fixture(page); await page.goto('/#chat'); await ask(page, 'long');
  const answer = page.locator('.chat-message-assistant').first(); await expect(answer).toContainText('Конец длинного ответа.');
  const log = page.getByRole('log', { name: 'Диалог с помощником' });
  const answerBox = await answer.boundingBox(), logBox = await log.boundingBox();
  expect(answerBox.y).toBeGreaterThanOrEqual(logBox.y); expect(answerBox.y).toBeLessThan(logBox.y + 40);
  await checkComposer(page);
  await ask(page, 'second'); await expect(page.getByRole('status')).toContainText('Ищу информацию');
  await log.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  await expect(page.locator('.chat-message-assistant').last()).toHaveText(/Второй ответ/);
  expect(await log.evaluate(el => el.scrollTop)).toBeLessThan(20);
  await page.getByRole('button', { name: 'К последним сообщениям' }).click();
  expect(await log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(10);
  await checkComposer(page);
});

test('clarification choices and follow-ups keep context and a new dialogue clears it', async ({ page }) => {
  const requests = await fixture(page); await page.goto('/#chat'); await ask(page, 'teacher');
  await expect(page.getByRole('list', { name: 'Уточните запись' }).getByRole('button')).toHaveCount(2);
  await expect(page.locator('[aria-label="Маршруты к найденным местам"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'First Teacher Fixture · I308', exact: true }).click();
  await expect(page.locator('.chat-message-assistant').last()).toContainText('First Teacher Fixture — I308');
  expect(requests.at(-1).selection).toEqual({ type: 'person', id: 41 });
  await page.getByRole('button', { name: 'А какой этаж?', exact: true }).click();
  await expect.poll(() => requests.length).toBe(3); expect(requests.at(-1).context).toEqual({ type: 'person', id: 41 });
  await expect(page.getByRole('button', { name: 'Новый диалог', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый диалог', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Чем помочь?' })).toBeVisible(); await expect(page.locator('.chat-message')).toHaveCount(0);
  await ask(page, 'new'); await expect.poll(() => requests.length).toBe(4);
  expect(requests.at(-1).context).toBeNull(); expect(requests.at(-1).history).toEqual([]);
});

test('failed questions can be retried or edited without duplicate history', async ({ page }) => {
  const requests = await fixture(page); await page.goto('/#chat'); await ask(page, 'retry');
  await expect(page.getByRole('alert')).toContainText('Ваш вопрос сохранён.'); await expect(page.getByRole('textbox', { name: 'Ваш вопрос' })).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Повторить запрос', exact: true }).click();
  await expect(page.locator('.chat-message-assistant')).toHaveCount(1); await expect(page.locator('.chat-message-user')).toHaveCount(1);
  expect(requests[0].history).toEqual(requests[1].history);
  await ask(page, 'edit'); await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Изменить вопрос', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Ваш вопрос' })).toHaveValue('edit'); await expect(page.getByRole('textbox', { name: 'Ваш вопрос' })).toBeFocused();
  await expect(page.locator('.chat-message-user')).toHaveCount(1);
  await ask(page, 'edited'); await expect(page.locator('.chat-message-assistant')).toHaveCount(2);
  expect(requests.at(-1).history.some(item => item.content === 'edit')).toBe(false);
});
