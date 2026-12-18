# Suspend Resource

[Ready resource](https://github.com/holepunchto/ready-resource) with resume/suspend functionality.

```
npm install suspend-resource
```

## Usage

```js
const SuspendResource = require('suspend-resource')

class Thing extends SuspendResource {
  constructor() {
    super()
  }

  async _open() {
    // open the resource
  }

  async _close() {
    // close the resource
  }

  async _suspend() {
    // suspend the resource (only implement if suspend/resume is required)
  }

  async _resume_() {
    // resume the resource (only implement if suspend/resume is required)
  }

  _unsuspend() {
    // called when resume is called while _suspend is running, make _suspend return early (optional)
  }

  _unresume() {
    // called when suspend is called while _resume is running, make _resume return early (optional)
  }
}

const r = new Thing()

await r.ready() // calls _open once
await r.ready() // noop

await r.suspend() // calls _suspend once
await r.suspend() // noop

await r.resume() // calls _resume once
await r.resume() // noop

await Promise.all([r.suspend(), r.resume()]) // ends up resumed, since resume is the last method to be called

const suspending = r.suspend()
await r.resume() // calls _unsuspend, waits for _suspend to return, then calls _resume
await suspending

await r.close()
```

## Undoing a suspend or resume

`_unsuspend` and `_unresume` are optional and synchronous. They let a suspend or resume that is no longer wanted return early, instead of running to the end.

- `_unsuspend()` is called when `resume()` is called while `_suspend` is running.
- `_unresume()` is called when `suspend()` is called while `_resume` is running.

Each is called once per running `_suspend` or `_resume`. `_suspend` and `_resume` never run at the same time: after `_unsuspend`, `_resume` is called once `_suspend` has returned, so `_resume` has to handle a resource that is only partly suspended. The same goes for `_suspend` after `_unresume`.

If `suspend()` is called again before the `_suspend` that got `_unsuspend` has returned, `_suspend` is called again once it has. The same goes for `_resume`.
