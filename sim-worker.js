'use strict';
importScripts('engine.js?v=2.0-preview');
self.onmessage = ({data: input}) => {
  try { self.postMessage({result: self.FFFL.forecast(self.FFFL.validate(input.data), input.overrides, input.runs)}); }
  catch (err) { self.postMessage({error: String(err.message || err)}); }
};
