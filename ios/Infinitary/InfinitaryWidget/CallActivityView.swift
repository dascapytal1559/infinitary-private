import ActivityKit
import InfinitaryKit
import SwiftUI
import WidgetKit

/// The call's Live Activity (docs/ios.md, "A call on the Lock Screen"): that a call is on and for how long, with Mute and
/// End, on the Lock Screen and in the Dynamic Island.
struct CallActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivity.self) { context in
            CallOnLockScreen(context: context)
        } dynamicIsland: { context in
            DynamicIsland {
                // One region holds the whole row: iOS sets the middle one lower than those beside it.
                DynamicIslandExpandedRegion(.bottom) { CallRow(context: context) }
            } compactLeading: {
                CallMark(context: context)
            } compactTrailing: {
                if !context.isStale {
                    CallTime(since: context.attributes.since).font(CallFont.caption).multilineTextAlignment(.trailing).frame(width: 52)
                }
            } minimal: {
                CallMark(context: context)
            }
        }
    }
}

private enum CallFont {
    static let title = Font.system(.subheadline).weight(.medium)
    static let standing = Font.system(.subheadline)
    static let time = Font.system(.title3).weight(.medium).monospacedDigit()
    static let caption = Font.system(.footnote).weight(.medium).monospacedDigit()
}

/// The Lock Screen's box, in the app's own colors for the mode iOS draws it in.
private struct CallOnLockScreen: View {
    let context: ActivityViewContext<CallActivity>
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let colors = GlanceColors(context.attributes.colors, dark: scheme == .dark)
        CallRow(context: context)
            .padding(16)
            .foregroundStyle(colors.text)
            .environment(\.glanceColors, colors)
            // iOS leaves out the tint until a Live Activity's first change, so the row paints its own background too.
            .background(colors.background)
            .activityBackgroundTint(colors.background)
            .activitySystemActionForegroundColor(colors.text)
    }
}

private struct CallRow: View {
    let context: ActivityViewContext<CallActivity>

    var body: some View {
        HStack(spacing: 12) {
            GlanceFirstMate(working: 0).frame(width: 44, height: 44)
            VStack(alignment: .leading, spacing: 2) {
                CallTitle(context: context)
                if !context.isStale {
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) { standing }
                        VStack(alignment: .leading, spacing: 2) { standing }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !context.isStale { CallPresses(call: context.attributes.call, muted: context.state.muted) }
        }
    }

    // The time takes all the width it is given, so it is given an hour's worth and stands last.
    @ViewBuilder private var standing: some View {
        CallStanding(state: context.state)
        CallTime(since: context.attributes.since).font(CallFont.time).frame(width: 76, alignment: .leading)
    }
}

extension ActivityViewContext<CallActivity> {
    /// A drawing the app has not refreshed for some minutes belongs to an app that was ended, so it says the call may be
    /// over rather than counting on.
    fileprivate var callTitle: String { isStale ? PhoneMessages.phoneCallMayBeOver() : PhoneMessages.phoneCallControls() }
}

private struct CallTitle: View {
    let context: ActivityViewContext<CallActivity>

    var body: some View {
        Text(context.callTitle)
            .font(CallFont.title).lineLimit(2).minimumScaleFactor(0.8)
    }
}

/// How the call stands while it is muted or held, in the words of the app's own row.
private struct CallStanding: View {
    let state: CallActivity.ContentState
    @Environment(\.glanceColors) private var colors

    var body: some View {
        if let words { Text(words).font(CallFont.standing).foregroundStyle(colors.secondary).lineLimit(1) }
    }

    private var words: String? {
        switch (state.holding, state.muted) {
        case (true, true): PhoneMessages.phoneCallHeldMuted()
        case (true, false): PhoneMessages.phoneCallHolding()
        case (false, true): PhoneMessages.phoneCallMuted()
        case (false, false): nil
        }
    }
}

/// iOS counts the time itself, so it runs while the app draws nothing. It stops at the end of the range, which no Live
/// Activity reaches.
private struct CallTime: View {
    let since: Date
    var body: some View {
        Text(timerInterval: since...since.addingTimeInterval(24 * 3600), countsDown: false)
            .lineLimit(1).minimumScaleFactor(0.7)
    }
}

private struct CallMark: View {
    let context: ActivityViewContext<CallActivity>
    @Environment(\.glanceColors) private var colors
    var body: some View {
        let muted = context.state.muted && !context.isStale
        Image(systemName: context.isStale ? "questionmark.circle" : muted ? "mic.slash" : "phone").foregroundStyle(colors.accent)
            .accessibilityLabel(muted ? PhoneMessages.phoneCallMuted() : context.callTitle)
    }
}

/// Mute and End as the app draws them, each in a circle a thumb can hit.
private struct CallPresses: View {
    let call: String, muted: Bool
    @Environment(\.glanceColors) private var colors

    var body: some View {
        HStack(spacing: 8) {
            Toggle(isOn: muted, intent: MuteCallIntent(call: call, muted: !muted)) { Text(PhoneMessages.phoneCallMute()) }
                .toggleStyle(CallMuteStyle()).accessibilityIdentifier("call-activity-mute")
            Button(intent: EndCallIntent(call: call)) {
                Image(systemName: "phone.down.fill").modifier(CallCircle(fill: .red, mark: .white))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(PhoneMessages.phoneCallEnd()).accessibilityIdentifier("call-activity-end")
        }
    }
}

/// iOS turns the drawing over at the press, before the app has answered it.
private struct CallMuteStyle: ToggleStyle {
    @Environment(\.glanceColors) private var colors
    func makeBody(configuration: Configuration) -> some View {
        Image(systemName: configuration.isOn ? "mic.slash.fill" : "mic.fill")
            .modifier(configuration.isOn ? CallCircle(fill: colors.text, mark: colors.background)
                : CallCircle(fill: colors.text.opacity(0.14), mark: colors.text))
            .accessibilityLabel(PhoneMessages.phoneCallMute())
    }
}

private struct CallCircle: ViewModifier {
    let fill: Color, mark: Color
    func body(content: Content) -> some View {
        content.font(.system(size: 17, weight: .medium)).foregroundStyle(mark)
            .frame(width: 44, height: 44).background(Circle().fill(fill)).contentShape(Circle())
    }
}
