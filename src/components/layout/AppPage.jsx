import { Page } from '../ui/primitives.jsx'
import SyncBanner from './SyncBanner.jsx'

/** A screen with the standard header and the sync/demo status strip. */
export default function AppPage(props) {
  return <Page banner={<SyncBanner />} {...props} />
}
