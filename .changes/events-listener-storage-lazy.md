Section: Changed

**Button**: the event listener storage is made on the first `on` subscription, so an emitter nobody subscribes to keeps no Map on the idle heap. (#1100)
