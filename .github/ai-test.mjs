const T = process.env.CLOUDFLARE_API_TOKEN;
const H = { authorization: `Bearer ${T}`, 'content-type': 'application/json' };
const acc = process.env.CLOUDFLARE_ACCOUNT_ID || (await (await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: H })).json()).result?.[0]?.id;
const wiki = async (lang, q) => {
  const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=2&gsrsearch=${encodeURIComponent(q)}&prop=extracts&exintro=1&explaintext=1&exchars=700`;
  try { const r = await fetch(u, { headers: { 'user-agent': 'kino-bot/1.0 (https://github.com/abdrkhmnv/kino-bot)' } }); const j = await r.json(); return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index).map((p) => `${p.title}: ${p.extract}`).join('\n').slice(0, 1200); } catch (e) { return `ERR ${e.message}`; }
};
const run = async (model, messages, max = 1200) => {
  const t = Date.now();
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/${model}`, { method: 'POST', headers: H, body: JSON.stringify({ messages, max_tokens: max, temperature: 0.2 }) });
  const j = await r.json();
  return { s: r.status, ms: Date.now() - t, out: j.result?.response ?? j.result?.choices?.[0]?.message?.content ?? JSON.stringify(j).slice(0, 400), u: j.result?.usage };
};
const names = ['Kalmar oʻyini', 'Qora oyna', 'Naruto', 'Iblislar qotili', 'Buyuk asr', 'Taxtlar oʻyini', 'Goblin', 'Pingvin'];
const sys = 'You identify TV titles. Input: Uzbek (Latin) names of TV series, dramas, anime. Answer ONLY a JSON array; for each: {"n":number,"original":"original/English title","year":number|null,"country":"","kind":"anime|drama|serial|multfilm","sure":0-100}. "drama" = Asian (Korean/Chinese/Japanese/Thai/Turkish is NOT drama) live-action. If unknown set original "" and sure 0.';
for (const m of ['@cf/google/gemma-4-26b-a4b-it', '@cf/openai/gpt-oss-120b', '@cf/moonshotai/kimi-k2.5', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']) {
  const a = await run(m, [{ role: 'system', content: sys }, { role: 'user', content: names.map((n, i) => `${i + 1}. ${n}`).join('\n') }], 3000);
  console.log(`\n=== ${m} ${a.s} ${a.ms}ms ${JSON.stringify(a.u)}\n${typeof a.out === 'string' ? a.out : JSON.stringify(a.out)}`);
  if (a.s !== 200) continue;
  for (const [n, o] of [['Kalmar oʻyini', 'Squid Game TV series'], ['Iblislar qotili', 'Demon Slayer: Kimetsu no Yaiba anime']]) {
    const w = await wiki('en', o);
    const d = await run(m, [{ role: 'system', content: 'Sen oʻzbek tilida toʻgʻri va ravon yozadigan kino muharririsan. Berilgan manbaga tayanib, serial haqida 2-3 jumlali qisqa tavsif yoz (lotin alifbosi, 300 belgigacha). Faqat syujet boshlanishi, spoylersiz. Manbada yoʻq narsani qoʻshma. Faqat tavsifning oʻzini yoz.' }, { role: 'user', content: `Serial: ${n}\nManba:\n${w}` }], 2000);
    console.log(`--- ${n} (${d.ms}ms ${JSON.stringify(d.u)}): ${d.out}`);
  }
}
console.log('\nWIKI', (await wiki('en', 'Squid Game TV series')).slice(0, 300));
