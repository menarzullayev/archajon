import { describe, expect, it } from 'vitest';
import { memoryState } from '../src/state.js';

// idea 23: the latest card video's file_id per person (the state the Video share tile reads through the internal route)
describe('the stored card video (idea 23)', () => {
  it('nothing until a video is sent; the latest file_id wins; each person has their own', async () => {
    const st = memoryState();
    expect(await st.videoOf!(1)).toBeNull();
    await st.setVideo!(1, 'v-old');
    await st.setVideo!(1, 'v-new');
    await st.setVideo!(2, 'v-other');
    expect(await st.videoOf!(1)).toBe('v-new');
    expect(await st.videoOf!(2)).toBe('v-other');
  });
});
