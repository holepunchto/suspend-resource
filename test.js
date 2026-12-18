const rrp = require('resolve-reject-promise')
const test = require('brittle')
const Resource = require('./')

test('basic', async function (t) {
  const r = new Resource()

  let opened = false
  let closed = false

  r._open = async function () {
    opened = true
  }

  r._close = async function () {
    closed = true
  }

  await r.ready()

  t.is(opened, true)
  t.is(closed, false)

  await r.close()

  t.is(opened, true)
  t.is(closed, true)
})

test('basic - close when open throws', async function (t) {
  const r = new Resource()

  let triggered = false

  r._open = async function () {
    throw new Error('Synthetic')
  }

  r._close = async function () {
    triggered = true
  }

  await t.exception(r.ready(), /Synthetic/)

  t.is(r.opened, false)
  t.is(triggered, false)
  t.is(r.closed, true) // autocloses

  await t.execution(r.close())

  t.is(r.opened, false)
  t.is(triggered, false)
  t.is(r.closed, true)
})

test('ready rejecting emits close', async (t) => {
  t.plan(4)

  const r = new Resource()
  r._open = () => Promise.reject(new Error('bad open'))

  r.on('close', () => {
    t.pass('emitted close')
    t.ok(r.closed)
    t.ok(r.closing)
  })

  await t.exception(r.ready())
})

test('basic suspend and resume', async function (t) {
  const r = new Resource()

  let nrSuspends = 0
  let nrResumes = 0
  r._suspend = async function () {
    nrSuspends++
  }

  r._resume = async function () {
    nrResumes++
  }

  t.is(r.suspended, false, 'init not suspended by default')
  t.is(r.opened, false, 'sanity check')

  await r.suspend()
  t.is(r.suspended, true, 'suspended now')
  t.is(nrSuspends, 1, '_suspend ran')
  t.is(r.opened, true, 'suspending before ready ensures ready runs')

  await r.suspend()
  t.is(nrSuspends, 1, 'suspending while suspended does not call _suspend')
  t.is(r.suspended, true, 'suspended still')

  await r.resume()
  t.is(nrResumes, 1, '_resume ran')
  t.is(r.suspended, false, 'resumed now')

  await r.resume()
  t.is(nrResumes, 1, 'resuming while resumed does not call _resume again')
  t.is(r.suspended, false, 'resumed still')

  await r.suspend()
  t.is(nrSuspends, 2, 'suspend runs again if resumed before')
  t.is(r.suspended, true, 'suspended')
})

test('can init with suspended: true', async function (t) {
  const r = new Resource({ suspended: true })

  let nrSuspends = 0
  let nrResumes = 0
  r._suspend = async function () {
    nrSuspends++
  }

  r._resume = async function () {
    nrResumes++
  }

  t.is(r.suspended, true, 'suspended by default')

  await r.resume()
  t.is(nrResumes, 1, '_resume ran')
  t.is(r.suspended, false, 'resumed now')
  t.is(nrSuspends, 0, 'sanity check (suspend never ran')
})

test('suspend and resume race conditions', async function (t) {
  const r = new Resource()

  let nrSuspends = 0
  let nrResumes = 0

  r._suspend = async function () {
    nrSuspends++
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  r._resume = async function () {
    nrResumes++
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  await r.ready()
  t.is(r.suspended, false, 'init not suspended (sanity check)')

  {
    const susProm = r.suspend()
    const resProm = r.resume()
    await Promise.all([susProm, resProm])
    t.is(r.suspended, false, 'last action (resume) wins')
  }

  t.is(r.suspended, false, 'not suspended (sanity check)')
  {
    const susProm = r.suspend()
    const resProm = r.resume()
    const reSusProm = r.suspend()
    await Promise.all([susProm, resProm, reSusProm])
    t.is(r.suspended, true, 'last action (suspend) wins')
  }

  t.is(r.suspended, true, 'suspended (sanity check)')
  const initSuspends = nrSuspends
  const initResumes = nrResumes
  {
    const susProm = r.resume()
    const laterProms = []
    // DEVNOTE: These promises can never reject, so no need for catch handlers
    {
      const { resolve, promise } = rrp()
      laterProms.push(promise)
      setTimeout(async () => {
        await r.suspend()
        resolve()
      }, 100)
    }
    {
      const { resolve, promise } = rrp()
      laterProms.push(promise)
      setTimeout(async () => {
        await r.resume()
        resolve()
      }, 150)
    }
    {
      const { resolve, promise } = rrp()
      laterProms.push(promise)
      setTimeout(async () => {
        await r.suspend()
        resolve()
      }, 200)
    }

    await susProm
    t.is(r.suspended, false, 'resume ran to completion')
    t.is(r.shouldBeSuspended, true, 'desired state shows it should be suspended')

    await Promise.all(laterProms)
    t.is(r.suspended, true, 'ended up suspended')
    t.is(r.shouldBeSuspended, true, 'desired state shows it should be suspended')
    t.is(nrSuspends - initSuspends, 1, 'only ran _suspend once')
    t.is(nrResumes - initResumes, 1, 'only ran _resume once')
  }
})

test('suspend or resume errors -> no state change', async function (t) {
  const r = new Resource()

  let nrSuspends = 0
  let nrResumes = 0
  r._suspend = async function () {
    nrSuspends++
    return Promise.reject(new Error('I throw'))
  }

  r._resume = async function () {
    nrResumes++
    return Promise.reject(new Error('I throw'))
  }

  t.is(r.suspended, false, 'not suspended (sanity check)')

  await t.exception(async () => await r.suspend())
  t.is(nrSuspends, 1, 'sanity check')
  t.is(r.suspended, false, 'still not suspended if it throws')
  r._suspend = async function () {
    nrSuspends++
  }
  await r.suspend()
  t.is(r.suspended, true, 'suspended now it no longer errors')

  await t.exception(async () => await r.resume())
  t.is(nrResumes, 1, 'sanity check')
  t.is(r.suspended, true, 'still suspended if it throws')
  r._resume = async function () {
    nrResumes++
  }
  await r.resume()
  t.is(r.suspended, false, 'suspended no more now it no longer errors')
})

test('resume during a suspend calls _unsuspend once', async function (t) {
  const r = new Resource()

  const suspending = rrp()
  let nrUnsuspends = 0
  let nrResumes = 0

  r._suspend = function () {
    return suspending.promise
  }

  r._unsuspend = function () {
    nrUnsuspends++
    suspending.resolve()
  }

  r._resume = async function () {
    nrResumes++
  }

  await r.ready()

  await r.resume()
  t.is(nrUnsuspends, 0, 'not called when no suspend is running')

  const susProm = r.suspend()
  const reSusProm = r.suspend()
  t.is(nrUnsuspends, 0, 'not called by another suspend')

  const resProm = r.resume()
  t.is(nrUnsuspends, 1, 'called synchronously by resume')

  const reResProm = r.resume()
  t.is(nrUnsuspends, 1, 'called once per running suspend')

  await Promise.all([susProm, reSusProm, resProm, reResProm])
  t.is(nrResumes, 1, '_resume ran after the suspend returned')
  t.is(r.suspended, false, 'ended up resumed')
})

test('suspend during a resume calls _unresume once', async function (t) {
  const r = new Resource({ suspended: true })

  const resuming = rrp()
  let nrUnresumes = 0
  let nrSuspends = 0

  r._resume = function () {
    return resuming.promise
  }

  r._unresume = function () {
    nrUnresumes++
    resuming.resolve()
  }

  r._suspend = async function () {
    nrSuspends++
  }

  await r.ready()

  await r.suspend()
  t.is(nrUnresumes, 0, 'not called when no resume is running')

  const resProm = r.resume()
  const reResProm = r.resume()
  t.is(nrUnresumes, 0, 'not called by another resume')

  const susProm = r.suspend()
  t.is(nrUnresumes, 1, 'called synchronously by suspend')

  const reSusProm = r.suspend()
  t.is(nrUnresumes, 1, 'called once per running resume')

  await Promise.all([resProm, reResProm, susProm, reSusProm])
  t.is(nrSuspends, 1, '_suspend ran after the resume returned')
  t.is(r.suspended, true, 'ended up suspended')
})

test('suspend runs again when the running suspend was unsuspended', async function (t) {
  const r = new Resource()

  let suspending = null
  let nrSuspends = 0
  let nrResumes = 0

  r._suspend = function () {
    nrSuspends++
    suspending = rrp()
    return suspending.promise
  }

  r._unsuspend = function () {
    suspending.resolve()
  }

  r._resume = async function () {
    nrResumes++
  }

  r.on('suspend', () => t.is(nrSuspends, 2, 'suspend emitted after the second _suspend'))

  await r.ready()

  const susProm = r.suspend()
  const resProm = r.resume()
  const reSusProm = r.suspend()

  await resProm
  t.is(nrSuspends, 2, '_suspend ran again')
  t.is(r.suspended, false, 'not suspended while it runs again')

  suspending.resolve()
  await Promise.all([susProm, reSusProm])
  t.is(nrResumes, 0, '_resume never ran')
  t.is(r.suspended, true, 'ended up suspended')
})

test('resume runs again when the running resume was unresumed', async function (t) {
  const r = new Resource({ suspended: true })

  let resuming = null
  let nrResumes = 0
  let nrSuspends = 0

  r._resume = function () {
    nrResumes++
    resuming = rrp()
    return resuming.promise
  }

  r._unresume = function () {
    resuming.resolve()
  }

  r._suspend = async function () {
    nrSuspends++
  }

  r.on('resume', () => t.is(nrResumes, 2, 'resume emitted after the second _resume'))

  await r.ready()

  const resProm = r.resume()
  const susProm = r.suspend()
  const reResProm = r.resume()

  await susProm
  t.is(nrResumes, 2, '_resume ran again')
  t.is(r.suspended, true, 'still suspended while it runs again')

  resuming.resolve()
  await Promise.all([resProm, reResProm])
  t.is(nrSuspends, 0, '_suspend never ran')
  t.is(r.suspended, false, 'ended up resumed')
})

test('suspend does not run again without _unsuspend', async function (t) {
  const r = new Resource()

  const suspending = rrp()
  let nrSuspends = 0

  r._suspend = function () {
    nrSuspends++
    return suspending.promise
  }

  await r.ready()

  const susProm = r.suspend()
  const resProm = r.resume()
  const reSusProm = r.suspend()

  suspending.resolve()
  await Promise.all([susProm, resProm, reSusProm])
  t.is(nrSuspends, 1, '_suspend ran once')
  t.is(r.suspended, true, 'ended up suspended')
})

test('an unsuspended suspend does not run again once closing', async function (t) {
  const r = new Resource()

  const suspending = rrp()
  let nrSuspends = 0

  r._suspend = function () {
    nrSuspends++
    return suspending.promise
  }

  r._unsuspend = function () {
    suspending.resolve()
  }

  await r.ready()

  const susProm = r.suspend()
  const resProm = r.resume()
  const reSusProm = r.suspend()
  const closeProm = r.close()

  await Promise.all([susProm, resProm, reSusProm, closeProm])
  t.is(nrSuspends, 1, '_suspend ran once')
})
