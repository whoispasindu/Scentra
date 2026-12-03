let sampleRunWanted = false;

export function requestSampleRun() {
  sampleRunWanted = true;
}

export function takeSampleRun(): boolean {
  const wanted = sampleRunWanted;
  sampleRunWanted = false;
  return wanted;
}
