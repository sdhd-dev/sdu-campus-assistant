import { test, expect } from '@playwright/test';

// Synthetic provider responses only. Real consent is a separate manual check.
async function fixture(page, connected = true) {
  const state = { connected, error: null, connectCalls: 0, disconnectCalls: 0 };
  const common = { email: 'student@example.invalid', csrf_token: 'fixture-csrf', profile_type: 'STUDENT', directions_preference: 'BRIEF' };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = {}, status = 200;
    if (path === '/api/auth/me/') data = common;
    if (path === '/api/campus/catalog/') data = { quick_places: [] };
    if (path === '/api/profile/') data = { ...common, profile_types: [{ value:'STUDENT',label:'Student' },{value:'VISITOR',label:'Visitor'}], verified_affiliation:'STUDENT',university_email:'fixture@sdu.edu.kz',affiliation_source:'SDU_PLATFORM',verification_available:false };
    if (path === '/api/auth/security/') data = { ...common, google_available:false,google_linked:false,has_password:true,two_factor_enabled:false,email_two_factor_enabled:false,email_code_pending:false,recovery_codes_remaining:0,email_resend_in:0 };
    if (path === '/api/sdu/status/') data = { available:true,connected:state.connected,csrf_token:'fixture-csrf',identity:{fullname:'Student Fixture',student_id:'fixture-id'},scopes:['profile:read','schedule:read','transcript:read'] };
    if (path === '/api/sdu/connect/') {
      expect(route.request().headers()['x-csrftoken']).toBe('fixture-csrf');
      expect(route.request().method()).toBe('POST');state.connectCalls++;
      data = { authorization_url:'https://api-sdu.javazhan.tech/oauth/authorize?fixture=true' };
    }
    if (path === '/api/sdu/disconnect/') {
      expect(route.request().headers()['x-csrftoken']).toBe('fixture-csrf');
      state.connected=false;state.disconnectCalls++;data={connected:false};
    }
    if (path === '/api/sdu/schedule/') {
      data={source:'live_sdu',fetched_at:'2026-12-06T06:00:00Z',schedule:[
        {course_name:'Fixture Computer Networks',day_of_week:'Monday',start_time:'12:00',end_time:'13:00',room:'F107',teacher:'Teacher Fixture',navigation_target:{type:'room',id:15}},
        {course_name:'Fixture Room Unknown',day_of_week:'Tuesday',room:null,navigation_target:null},
      ]};
      if(state.error){status=state.error.status;data=state.error.data;}
    }
    if (path === '/api/sdu/profile/') data={source:'live_sdu',fetched_at:'2026-12-06T06:00:00Z',fullname:'Student Fixture',student_id:'fixture-id',email:null};
    if (path === '/api/sdu/transcript/') data={source:'live_sdu',fetched_at:'2026-12-06T06:00:00Z',courses:[{course_name:'Fixture Academic Course',course_code:'FIX101',letter_grade:null,grade_percent:null,credits:3,ects:null,passed:false}]};
    await route.fulfill({status,json:data});
  });
  return state;
}

test('My SDU shows scoped live data, routes only known rooms and preserves unknown grades on mobile', async ({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await fixture(page);await page.goto('/#student');
  await expect(page.getByRole('heading',{name:'Fixture Computer Networks'})).toBeVisible();
  await expect(page.locator('.sdu-lesson').first().getByRole('link',{name:'Directions'})).toHaveAttribute('href','#/map?type=room&id=15&navigate=1');
  await expect(page.locator('.sdu-lesson').nth(1)).toContainText('Room not provided');
  await expect(page.locator('.sdu-lesson').nth(1).getByRole('link')).toHaveCount(0);
  await page.getByRole('tab',{name:'Transcript',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Fixture Academic Course'})).toBeVisible();
  await expect(page.locator('.sdu-course')).toContainText('Not provided');
  await expect(page.locator('.sdu-course')).not.toContainText(/Failed|Fail|GPA/);
  await page.getByRole('tab',{name:'Profile',exact:true}).click();
  await expect(page.locator('.sdu-profile-data')).toContainText('Student Fixture');
  await expect(page.locator('.sdu-profile-data')).toContainText('Not provided');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`.local/playwright/my-sdu-${page.viewportSize().width}.png`,fullPage:true});
  expect(errors).toEqual([]);
});

test('SDU failures and token expiry preserve the local session; disconnect removes connection', async ({page})=>{
  const state=await fixture(page);state.error={status:504,data:{code:'upstream_timeout',detail:'SDU is taking too long to respond. Please try again.'}};
  await page.goto('/#student');
  await expect(page.getByRole('alert')).toContainText('taking too long');
  state.error={status:401,data:{code:'reconnect_required',detail:'Your SDU connection has expired or was revoked.'}};
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await expect(page.getByRole('link',{name:'Review SDU connection'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'My SDU',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Review SDU connection'}).click();
  await expect(page.getByRole('button',{name:'Disconnect SDU'})).toBeVisible();
  await page.getByRole('button',{name:'Disconnect SDU'}).click();
  await expect(page.getByRole('button',{name:'Connect SDU',exact:true})).toBeVisible();
  expect(state.disconnectCalls).toBe(1);
  await expect(page.getByRole('heading',{name:'Your campus profile'})).toBeVisible();
});

test('Connect SDU leaves for the provider consent page and cancellation leaves a usable account', async ({page})=>{
  const state=await fixture(page,false);
  await page.route('https://api-sdu.javazhan.tech/**',route=>route.fulfill({contentType:'text/html',body:'<h1>Fixture provider consent</h1>'}));
  await page.goto('/#profile?section=sdu&sdu=denied');
  await expect(page.locator('#profile-sdu').getByRole('status')).toContainText('Connection cancelled');
  await expect(page.locator('#profile-sdu')).toBeFocused();
  await page.getByRole('button',{name:'Connect SDU',exact:true}).click();
  await expect(page).toHaveURL('https://api-sdu.javazhan.tech/oauth/authorize?fixture=true');
  expect(state.connectCalls).toBe(1);
});
