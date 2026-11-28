export type Platform = "android" | "ios" | "desktop"

export function readPlatform(userAgent: string, platform: string, maxTouchPoints: number): Platform {
  const iosDevice = /iPad|iPhone|iPod/.test(userAgent)
  const iPadDesktop = platform === "MacIntel" && maxTouchPoints > 1
  if (iosDevice || iPadDesktop) return "ios"
  if (/Android/i.test(userAgent)) return "android"
  return "desktop"
}

export function isRunningStandalone(input: {
  displayModeStandalone: boolean
  iosStandalone: boolean
}): boolean {
  return input.displayModeStandalone || input.iosStandalone
}
