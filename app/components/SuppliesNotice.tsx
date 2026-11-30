// Says who is bringing the cleaning supplies, worded for whoever is looking.
// Red when the viewer has to bring them, green when the other side does, so
// both the customer and the Tidy Pro can tell at a glance whether it's on them.
export default function SuppliesNotice({
  provided,
  viewer,
  past = false,
  className = '',
}: {
  // The customer is supplying the cleaning supplies (will_provide_supplies).
  provided: boolean
  viewer: 'customer' | 'pro'
  // A finished booking: worded in the past tense.
  past?: boolean
  className?: string
}) {
  const viewerBrings = viewer === 'customer' ? provided : !provided
  const other = viewer === 'customer' ? 'Your Tidy Pro' : 'The customer'
  const text = viewerBrings
    ? past
      ? 'You provided the cleaning supplies'
      : "You'll provide the cleaning supplies"
    : past
      ? `${other} provided the cleaning supplies`
      : `${other} will provide the cleaning supplies`
  return <p className={`text-sm font-bold ${viewerBrings ? 'text-red-600' : 'text-green-700'} ${className}`}>{text}</p>
}
