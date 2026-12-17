import OriginalPage from '@/app/transcribe/page'

export const metadata = {
  title: 'Persian Audio Transcription and Meeting Summary | PromptsFA',
  description: 'Transcribe Persian audio, review speaker-separated dialogue, and create meeting summaries, decisions, and tasks.',
  alternates: {
    canonical: 'https://promptsfa.ir/en/transcribe',
    languages: {
      'fa-IR': 'https://promptsfa.ir/transcribe',
      'en-US': 'https://promptsfa.ir/en/transcribe',
    },
  },
}

export default function EnPage(props: any) {
  return <OriginalPage {...props} />
}