// Context objects live in their own module so hot-reloading a provider during
// development doesn't create a new context and orphan existing consumers.
import { createContext } from 'react'

export const StoreCtx = createContext(null)
export const UICtx = createContext(null)
