import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Opt in only against the isolated release rehearsal database. Credentials are ignored.
test('real photo and description go from private submission to admin approval to publication', async ({browser},testInfo)=>{
  test.skip(!process.env.MODERATION_FIXTURE,'Requires an isolated moderation fixture.');
  const fixture=JSON.parse(readFileSync(process.env.MODERATION_FIXTURE,'utf8'));
  const baseURL=testInfo.project.use.baseURL;
  const uploader=await browser.newContext({baseURL,viewport:{width:390,height:844}});
  const reader=await browser.newContext({baseURL,viewport:{width:1280,height:900}});
  const moderator=await browser.newContext({baseURL,viewport:{width:1280,height:900}});
  async function login(context,account){
    const page=await context.newPage();await page.goto('/#login');
    await page.getByLabel('Email',{exact:true}).fill(account.email);
    await page.getByLabel('Password',{exact:true}).fill(account.password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Where do you need to go?'})).toBeVisible();return page;
  }
  try {
    const owner=await login(uploader,fixture.uploader);
    await owner.goto(`/#/map?type=room&id=${fixture.room.id}`);
    const photos=owner.getByRole('region',{name:'Campus photos'});
    await photos.getByLabel('Upload a photo (JPG, PNG or WebP, up to 4 MB)').setInputFiles('.local/moderation-demo.png');
    await photos.getByLabel('Photo caption (optional)').fill('Demo: synthetic moderation image');
    await photos.getByRole('button',{name:'Upload photo',exact:true}).click();
    await expect(photos).toContainText('Awaiting approval');
    const gallery=await (await owner.request.get(`/api/campus/photos/?type=room&id=${fixture.room.id}`)).json();
    const photo=gallery.photos.find(row=>row.caption==='Demo: synthetic moderation image');expect(photo.approved).toBe(false);
    const editor=owner.getByRole('region',{name:`Room ${fixture.room.code} description`,exact:true});
    const description='Demo only: this description demonstrates administrator review.';
    if(await editor.getByRole('button',{name:'Suggest description',exact:true}).count()) {
      await editor.getByRole('button',{name:'Suggest description',exact:true}).click();
      await editor.getByLabel('Describe what this room is used for (English)').fill(description);
      await editor.getByRole('button',{name:'Send for review',exact:true}).click();
    }
    await expect(editor).toContainText('awaiting administrator review');
    await owner.screenshot({path:'.local/playwright-live/moderation-pending-mobile.png',fullPage:true});
    const viewer=await login(reader,fixture.reader);
    await viewer.goto(`/#/map?type=room&id=${fixture.room.id}`);
    await expect(viewer.getByRole('region',{name:'Campus photos'})).not.toContainText('Demo: synthetic moderation image');
    expect((await viewer.request.get(new URL(photo.url).pathname)).status()).toBe(404);
    const before=await(await viewer.request.get(`/api/campus/location/?type=room&id=${fixture.room.id}`)).json();
    expect(before.description).toBe(fixture.room.description);
    const admin=await moderator.newPage();await admin.goto('/admin/login/');
    await admin.locator('[name=username]').fill(fixture.admin.email);await admin.locator('[name=password]').fill(fixture.admin.password);
    await admin.locator('input[type=submit]').click();await expect(admin.getByRole('button',{name:'Log out',exact:true})).toBeVisible();
    await admin.goto('/admin/campus/campusphoto/');
    await admin.locator(`input[name=_selected_action][value="${photo.id}"]`).check();
    await admin.locator('select[name=action]').selectOption('approve_photos');await admin.getByRole('button',{name:'Go',exact:true}).click();
    await admin.goto('/admin/campus/roomdescriptionsuggestion/');
    await admin.locator('input[name=_selected_action]').first().check();await admin.locator('select[name=action]').selectOption('approve_selected');
    await admin.getByRole('button',{name:'Go',exact:true}).click();
    await admin.screenshot({path:'.local/playwright-live/moderation-admin-approved.png',fullPage:true});
    await viewer.reload();
    await expect(viewer.getByRole('region',{name:'Campus photos'})).toContainText('Demo: synthetic moderation image');
    await expect(viewer.getByRole('region',{name:`Room ${fixture.room.code} description`,exact:true})).toContainText(description);
    expect((await viewer.request.get(new URL(photo.url).pathname)).status()).toBe(200);
    await viewer.screenshot({path:'.local/playwright-live/moderation-published-desktop.png',fullPage:true});
  } finally {await uploader.close();await reader.close();await moderator.close();}
});
