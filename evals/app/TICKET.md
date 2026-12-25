# The app has to know when somebody looks at it

This app runs on a tablet on the wall of a museum. The shell of the tablet is `Kiosk` in `src/kiosk.ts`. Use `@priemskiyyy/pulse`, which is installed.

The tests of the reviewer call the functions exactly as they are written here. Done means that `npm run check` is green, that each part has a test of its own, and that there is no `any`, no type assertion (`as`), no `!` and no silenced error in `src`.

## 1. The adapter

`src/fromKiosk.ts` exports `fromKiosk(kiosk)`, an adapter for Pulse.

- `on`: people see the app and can touch it. `dimmed`: they see it, and touch does nothing. `off`: nobody sees it. `booting`: the shell does not know yet.
- After a fault, the shell does not know what the screen shows until it says so again. The app has to hear about the fault.
- A tablet that is not connected is nothing special. The app starts, and does not know whether anybody looks.

## 2. Fresh when somebody comes back

`src/refresh.ts` exports `refreshOnReturn(pulse, { staleAfter, refresh })`. It answers a function that stops it.

When people can see the app again after `staleAfter` milliseconds or more, `refresh` runs. When nobody knows how long it was, it runs too. What the app sees first after its start is no return.

## 3. Seen or not

`src/receipts.ts` exports `canCountAsSeen(pulse)`, a boolean. An exhibit counts as seen only while people see the app and can touch it. When the app does not know, it does not count.
