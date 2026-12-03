import 'dart:convert';
import 'package:material_ui/material_ui.dart';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:navora_operations/main.dart';
import 'package:navora_operations/navora_api.dart';

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('release accepts an HTTPS website origin only', () {
    expect(
      NavoraApi.parseBase('https://navora.example', release: true).host,
      'navora.example',
    );
    for (final value in [
      'http://10.0.2.2:3000',
      'https://aura.example/redirect',
      'https://user@aura.example',
      'https://aura.example?next=other',
    ]) {
      expect(
        () => NavoraApi.parseBase(value, release: true),
        throwsFormatException,
      );
    }
  });

  testWidgets('signs in by staff ID and loads the assigned branch', (
    tester,
  ) async {
    final session = 'aurevia_session=${'A' * 43}';
    var authenticated = false;
    final client = MockClient((request) async {
      expect(request.headers['X-Aurevia-Client'], '1');
      if (request.url.path == '/backend/auth/login') {
        expect(jsonDecode(request.body), {
          'username': 'desk-navora',
          'password': 'correct-test-password',
        });
        authenticated = true;
        return http.Response(
          '{}',
          201,
          headers: {'set-cookie': '$session; Path=/; HttpOnly; SameSite=Lax'},
        );
      }
      if (authenticated) expect(request.headers['Cookie'], session);
      final data = switch (request.url.path) {
        '/backend/auth/me' => authenticated ? {'name': 'Front Desk'} : null,
        '/backend/ops/branches' => [
          {
            'id': 'test-branch',
            'type': 'HOTEL',
            'name': 'Navora Suites',
            'permissions': ['hotel', 'attendance'],
          },
        ],
        '/backend/events/cursor' => {'id': '7'},
        '/backend/ops/test-branch/bookings' || '/backend/events' => [],
        _ => throw StateError('${request.url}'),
      };
      return http.Response(jsonEncode(data), 200);
    });

    await tester.pumpWidget(
      NavoraApp(api: NavoraApi(Uri.https('navora.example'), client: client)),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Email or staff ID'),
      'desk-navora',
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Password'),
      'correct-test-password',
    );
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Navora Suites'), findsOneWidget);
    expect(find.text('Stays'), findsOneWidget);
    expect(find.text('Kitchen'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
}
