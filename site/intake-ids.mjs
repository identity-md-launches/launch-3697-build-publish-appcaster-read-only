// The Intake contract's address and its Requested topic: shared by the live reader (live.mjs) and the
// orders reader (orders.mjs), so the home page's live chunk does not pull in the whole orders module.
import { keccak256 } from './codec/keccak.mjs';
export const INTAKE = '0xa43e6f75ee006411f79ac1c84120606c2330de82';
export const TOPIC_REQUESTED = keccak256('Requested(bytes32,address,bytes32,bytes,address,bytes4,address,uint256)');
