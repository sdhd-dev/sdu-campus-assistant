export async function openNavigation(page) {
  if (page.viewportSize().width <= 900) {
    await page.getByRole('button', { name: 'More sections', exact: true }).click();
    return page.getByRole('navigation', { name: 'More navigation', exact: true });
  }
  return page.getByRole('navigation', { name: 'Main navigation', exact: true });
}
export async function openProfile(page) {
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('link', { name: 'My profile', exact: true }).click();
}
export async function openSection(page, name) {
  const navigation = await openNavigation(page);
  await navigation.getByRole('link', { name, exact: true }).click();
}
