// 'sdk' importlarini testdagi soxta SDK ga yoʻnaltiradi
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'sdk' || spec === 'sdk/db') return { url: new URL('./sdk.js', import.meta.url).href, shortCircuit: true };
    return next(spec, ctx);
  },
});
