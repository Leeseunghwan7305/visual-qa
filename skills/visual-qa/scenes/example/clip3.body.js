await p.goto(BASE); await W(1000);
await rule('S5', '휴대폰 폭에서도 입력창이 화면 안에 들어온다');
await addTodo('휴대폰에서 추가');
const box = await p.getByPlaceholder('What needs to be done?').boundingBox();
const vw = await p.evaluate(() => innerWidth);
const fits = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
await done('S5', fits && box && box.x >= 0 && box.x + box.width <= vw + 1, '가로 넘침 없음 · 입력창 ' + Math.round(box ? box.width : 0) + 'px');
