// 이 장면 폴더에서만 쓰는 도우미 — 모든 clipN.body.js 앞에 들어간다.
// 로그인이 필요한 앱이면 여기에 login 을 만든다. 예:
//   const login = async (id, pw) => { await p.goto(BASE + '/login'); await p.fill('#id', id); await p.fill('#pw', pw); await click(p.getByRole('button', { name: '로그인' })); }
const addTodo = async (text) => {
  const box = p.getByPlaceholder('What needs to be done?');
  await click(box);
  await box.pressSequentially(text, { delay: 40 });
  await box.press('Enter');
  await W(400);
};
