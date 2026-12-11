import { Card, CardContent, CardHeader } from '../components/ui/Card'

export function SyntheticGeneratorPage() {
  return (
    <div className="max-w-2xl">
      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Synthetic generation moved</div>
          <div className="text-sm text-[#667085]">
            You can now upload a dataset and generate synthetic rows from the same page.
          </div>
        </CardHeader>
        <CardContent className="pt-4 text-sm text-[#263445]">
          Please use the <span className="font-semibold text-[#263445]">Upload Dataset</span> page to:
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[#667085]">
            <li>Upload your CSV file</li>
            <li>Select the target column</li>
            <li>Choose how many synthetic rows to generate</li>
            <li>Automatically kick off AutoML training</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
