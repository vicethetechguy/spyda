import { FREE_UNTIL, setFreeClock } from '../src/lib/free-period.js'

// Prices are tested as they normally are, whatever day the tests run;
// free-period.test.ts turns the Christmas gift on where it is the subject.
setFreeClock(() => FREE_UNTIL)
