import { describe, expect, it } from 'vitest';
import { parseAmplitudePayload } from './amplitude';
describe('Amplitude adapter', () => {
  it('parses an HTTP API payload and removes identifying properties', () => {
    expect(parseAmplitudePayload(JSON.stringify({events:[{event_type:'button_clicked',user_id:'secret',event_properties:{button_name:'buy',email:'private@example.com'}}]}))).toEqual([{name:'button_clicked',properties:{button_name:'buy'}}]);
  });
  it('ignores malformed payloads', () => { expect(parseAmplitudePayload('not json')).toEqual([]); });
});
