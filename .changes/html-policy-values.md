Section: Fixed

**Markup options and the HTML policy.** With a policy configured through `configureHTML`, a value given where markup is expected that is not a string — an array, an object, a node — is converted to text once and passed through the policy. `null`, `undefined` and the empty string clear the element and do not reach the policy. A `TrustedHTML` recognised by `trustedTypes.isHTML`, and whatever the policy returns, are written as they are. With no policy set, values are written as before.
