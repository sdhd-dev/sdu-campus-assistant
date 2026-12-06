// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import LoginForm from './LoginForm.jsx';
import { authRequest } from './auth.js';
vi.mock('./auth.js',()=>({authRequest:vi.fn(),isSession:data=>Boolean(data?.email&&data?.csrf_token)}));
vi.mock('./GoogleButton.jsx',()=>({default:()=>null}));
vi.mock('./TwoFactorStep.jsx',()=>({default:()=>null}));
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let host,root;
beforeEach(()=>{vi.clearAllMocks();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});

test('a rejected CSRF check refreshes the cookie token and retries sign-in once',async()=>{
  let posts=0,gets=0;const onLogin=vi.fn();
  authRequest.mockImplementation(async(path,options={})=>{
    if(!options.method)return {response:{ok:true,status:200},data:{csrf_token:++gets===1?'stale':'fresh'}};
    posts++;
    if(posts===1)return {response:{ok:false,status:403},data:{detail:'CSRF rejected'}};
    expect(options.headers['X-CSRFToken']).toBe('fresh');
    return {response:{ok:true,status:200},data:{email:'fixture@example.invalid',csrf_token:'session-token'}};
  });
  await act(async()=>root.render(<LoginForm onLogin={onLogin}/>));
  await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(posts).toBe(2);expect(gets).toBe(2);expect(onLogin).toHaveBeenCalledOnce();
});
test('an uncertain network failure never repeats the password submission',async()=>{
  authRequest.mockResolvedValueOnce({response:{ok:true,status:200},data:{csrf_token:'fixture'}}).mockRejectedValueOnce(new Error('timeout'));
  const onLogin=vi.fn();await act(async()=>root.render(<LoginForm onLogin={onLogin}/>));
  await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(authRequest).toHaveBeenCalledTimes(2);expect(onLogin).not.toHaveBeenCalled();
});
