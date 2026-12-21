import { redirect } from 'next/navigation'

// The old verification form never sent anything anywhere. Applying to upload is the real intake.
export default function VerifyPage() {
  redirect('/apply')
}
