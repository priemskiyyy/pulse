# Delivery order

For each commit, Pulse runs these steps in order:

1. The snapshot changes.
2. Every state listener runs, in the order in which they were added.
3. Every transition listener runs, in the order in which they were added.
4. Errors are reported.
5. The `commit` diagnostic is delivered.

- Every callback of a commit reads that commit. An observation sent from inside a callback waits until the current commit's callbacks finish.
- A listener that throws is caught, and the other listeners still run. The error goes to `onError` with the origin `state-listener` or `transition-listener`.
- Delivery is synchronous: Pulse neither awaits nor catches a promise a listener returns.
