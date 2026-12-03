import CoreHaptics
import Foundation

/// Exercises the real Core Haptics pattern, without starting a motor or an engine.
@main
struct ContinuousVibrationPatternTests {
  static func main() throws {
    let cases: [(Bool, Double, [Double], [Double])] = [
      (false, 25_000, [0], [25]),
      (true, 25_000, [0, 8, 16, 24], [8, 8, 8, 1]),
      (true, 800, [0], [0.8]),
      (true, 8_000, [0], [8]),
      (true, 8_001, [0, 8], [8, 0.001]),
      (true, 24_650, [0, 8, 16, 24], [8, 8, 8, 0.65])
    ]
    for sharpness: Double? in [nil, 0.5] {
      for (waveform, durationMs, starts, lengths) in cases {
        let definition = try ContinuousVibrationPlayer.makePattern(
          durationMs: durationMs, intensity: 1, sharpness: sharpness, waveform: waveform)
        precondition(abs(definition.pattern.duration - durationMs / 1000) < 1e-9)
        precondition(definition.metadata["mode"] as? String == (waveform ? "waveform_once" : "standard"))
        let recorded = definition.metadata["events"] as! [[String: Double]]
        let exported = try definition.pattern.exportDictionary() as NSDictionary
        let entries = exported["Pattern"] as! [[String: Any]]
        precondition(entries.count == starts.count && recorded.count == starts.count)
        for (i, entry) in entries.enumerated() {
          let event = entry["Event"] as! [String: Any]
          precondition(event["EventType"] as? String == "HapticContinuous")
          precondition(abs((event["Time"] as! Double) - starts[i]) < 1e-9)
          precondition(abs((event["EventDuration"] as! Double) - lengths[i]) < 1e-9)
          precondition(abs(recorded[i]["relative_time_ms"]! - starts[i] * 1000) < 1e-9)
          precondition(abs(recorded[i]["duration_ms"]! - lengths[i] * 1000) < 1e-9)
          let parameters = event["EventParameters"] as! [[String: Any]]
          let values = Dictionary(uniqueKeysWithValues: parameters.map {
            ($0["ParameterID"] as! String, ($0["ParameterValue"] as! NSNumber).doubleValue)
          })
          precondition(values["HapticIntensity"] == 1)
          precondition(values["HapticSharpness"] == sharpness)
          precondition(parameters.count == (sharpness == nil ? 1 : 2))
        }
      }
    }
    for duration in [0, -1, Double.nan, Double.infinity, 25_001] {
      do {
        _ = try ContinuousVibrationPlayer.makePattern(
          durationMs: duration, intensity: 1, sharpness: 0.5, waveform: true)
        fatalError("Invalid duration accepted: \(duration)")
      } catch { /* Expected validation failure. */ }
    }
    for waveform in [false, true] {
      let definition = try ContinuousVibrationPlayer.makePattern(
        durationMs: 25_000, intensity: 1, sharpness: nil, waveform: waveform, paired: true)
      precondition(definition.metadata["mode"] as? String == "paired")
      precondition(definition.pattern.duration == 25)
      let exported = try definition.pattern.exportDictionary() as NSDictionary
      let entries = exported["Pattern"] as! [[String: Any]]
      precondition(entries.count == 4)
      for (index, entry) in entries.enumerated() {
        let event = entry["Event"] as! [String: Any]
        precondition(event["Time"] as! Double == Double(index * 7))
        precondition(event["EventDuration"] as! Double == 4)
        let parameters = event["EventParameters"] as! [[String: Any]]
        precondition(parameters.count == 1)
        precondition(parameters[0]["ParameterID"] as? String == "HapticIntensity")
        precondition((parameters[0]["ParameterValue"] as! NSNumber).doubleValue == 1)
      }
    }
    for sharpness in [-0.1, 1.1, Double.nan, Double.infinity] {
      do {
        _ = try ContinuousVibrationPlayer.makePattern(
          durationMs: 25_000, intensity: 1, sharpness: sharpness, waveform: false)
        fatalError("Invalid sharpness accepted: \(sharpness)")
      } catch { /* Expected validation failure. */ }
    }
    print("Core Haptics: single/segmented/paired OFF-ON timing, intensity=1, omitted/explicit sharpness and validation passed")
  }
}
