package com.rudnam.rentals.core.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.rudnam.rentals.core.data.Outcome
import java.util.Locale

/**
 * The server's messages (refusals) are written in English. In Japanese, the
 * known ones are translated, as the website does (web/src/i18n.tsx; this
 * table is jaServer in web/src/locales/ja.ts, and ServerTextTest keeps the
 * two the same). A pattern's {name} matches anything. English ones start
 * with a capital, as sentences.
 */
object ServerText {
    fun translate(message: String, locale: Locale): String {
        if (locale.language != "ja") return message.replaceFirstChar { it.titlecase(locale) }
        JA[message]?.let { return it }
        for (p in patterns) {
            val m = p.regex.matchEntire(message) ?: continue
            return Regex("\\{(\\w+)\\}").replace(p.translated) { r ->
                m.groupValues.getOrElse(p.names.indexOf(r.groupValues[1]) + 1) { "" }
            }
        }
        return message
    }

    private class Pattern(val regex: Regex, val names: List<String>, val translated: String)

    private val patterns: List<Pattern> by lazy {
        JA.filterKeys { '{' in it }.map { (en, ja) ->
            val names = mutableListOf<String>()
            val source = en.split(Regex("(?=\\{\\w+\\})|(?<=\\})")).joinToString("") { part ->
                if (Regex("^\\{\\w+\\}$").matches(part)) {
                    names += part.drop(1).dropLast(1)
                    "(.+?)"
                } else {
                    Regex.escape(part)
                }
            }
            Pattern(Regex(source), names, ja)
        }
    }

    internal val JA: Map<String, String> = mapOf(
        "sign in required" to "ログインしてください",
        "session expired; sign in again" to "セッションの有効期限が切れました。もう一度ログインしてください",
        "too many attempts; wait a minute and try again" to "試行回数が多すぎます。1分ほど待ってからもう一度お試しください",
        "enter a valid email address" to "有効なメールアドレスを入力してください",
        "sign-up is closed on this server" to "このサーバーでは新規登録を受け付けていません",
        "password must be {min} to {max} characters" to "パスワードは{min}〜{max}文字にしてください",
        "an account with this email already exists" to "このメールアドレスのアカウントはすでにあります",
        "email or password is incorrect" to "メールアドレスまたはパスワードが正しくありません",
        "a note must be 1 to {max} characters" to "メモは1〜{max}文字にしてください",
        "no such note" to "メモが見つかりません",
        "not found" to "見つかりません",
        "that sign-in took too long; try again" to "ログインに時間がかかりすぎました。もう一度お試しください",
        "the demo can't do this; create an account to use it" to "デモではこの操作はできません。使うにはアカウントを作成してください",
        "the email could not be sent; try again in a few minutes" to "メールを送信できませんでした。数分後にお試しください",
        "the password is incorrect" to "パスワードが違います",
        "this link has expired or was already used; ask for a new one" to "このリンクは期限切れか、すでに使われています。新しいリンクを依頼してください",
        "this server doesn't send email" to "このサーバーはメールを送信しません",
        "type your email address to confirm" to "確認のためメールアドレスを入力してください",
        "your email is already confirmed" to "メールアドレスはすでに確認済みです",
    )
}

/** A server message in the app's language. */
@Composable
fun serverText(message: String): String = ServerText.translate(message, currentLocale)

/** What to say about a call that didn't work: the server's reason, or that it can't be reached. Null when it worked. */
@Composable
fun <T> Outcome<T>.problem(): String? = when (this) {
    is Outcome.Done -> null
    Outcome.Offline -> stringResource(R.string.offline)
    Outcome.SignedOut -> null
    is Outcome.Refused -> if (message.isEmpty()) stringResource(R.string.went_wrong) else serverText(message)
}
