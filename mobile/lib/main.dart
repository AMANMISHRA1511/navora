import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'navora_api.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    runApp(NavoraApp(api: NavoraApi.configured()));
  } on FormatException catch (error) {
    runApp(
      MaterialApp(
        home: Scaffold(body: Center(child: Text(error.message))),
      ),
    );
  }
}

class NavoraApp extends StatelessWidget {
  const NavoraApp({super.key, required this.api});

  final NavoraApi api;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Navora',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff53153e)),
      scaffoldBackgroundColor: const Color(0xfffff7ee),
      inputDecorationTheme: const InputDecorationTheme(
        border: OutlineInputBorder(),
      ),
    ),
    home: Home(api: api),
  );
}

enum Desk {
  orders('Orders'),
  kitchen('Kitchen'),
  bookings('Stays'),
  dispatch('Dispatch'),
  captain('My deliveries'),
  attendance('Attendance'),
  revenue('Revenue');

  const Desk(this.label);
  final String label;
}

String money(dynamic cents) =>
    '₹${((cents is num ? cents : 0) / 100).toStringAsFixed(2)}';
String status(dynamic value) => '${value ?? ''}'.replaceAll('_', ' ');
String time(dynamic value) {
  if (value == null) return '';
  final parsed = DateTime.tryParse('$value')?.toLocal();
  return parsed == null
      ? '$value'
      : '${parsed.day}/${parsed.month}/${parsed.year} '
            '${parsed.hour.toString().padLeft(2, '0')}:${parsed.minute.toString().padLeft(2, '0')}';
}

class Home extends StatefulWidget {
  const Home({super.key, required this.api});

  final NavoraApi api;

  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> with WidgetsBindingObserver {
  NavoraApi get api => widget.api;

  final _id = TextEditingController();
  final _password = TextEditingController();
  final _newPassword = TextEditingController();
  RowData? _account;
  RowData? _branch;
  List<RowData> _branches = [];
  dynamic _data;
  Desk _desk = Desk.orders;
  Timer? _timer;
  String? _cursor;
  String? _error;
  bool _loading = true;
  bool _checking = false;
  bool _busy = false;
  int _view = 0;

  List<Desk> get _desks {
    final permissions = (_branch?['permissions'] as List?) ?? [];
    final restaurant = _branch?['type'] == 'RESTAURANT';
    return [
      if (_branch == null || restaurant && permissions.contains('order'))
        Desk.orders,
      if (restaurant && permissions.contains('kitchen')) Desk.kitchen,
      if (_branch == null || !restaurant && permissions.contains('hotel'))
        Desk.bookings,
      if (restaurant && permissions.contains('manage')) Desk.dispatch,
      if (permissions.contains('delivery-self')) Desk.captain,
      if (_branch != null) Desk.attendance,
      if (restaurant && permissions.contains('reports')) Desk.revenue,
    ];
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_start());
  }

  @override
  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _id.dispose();
    _password.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _timer?.cancel();
    if (state == AppLifecycleState.resumed && _account != null) _watch();
  }

  Future<void> _start() async {
    await _perform(() async {
      await api.restore();
      await _loadAccount();
    });
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _loadAccount() async {
    final account = await api.get('auth/me') as RowData?;
    final branches = account != null && account['mustChangePassword'] != true
        ? rows(await api.get('ops/branches'))
        : <RowData>[];
    if (!mounted) return;
    _timer?.cancel();
    setState(() {
      _view++;
      _cursor = null;
      _account = account;
      _branches = branches;
      _branch = branches.firstOrNull;
      _desk = _desks.first;
      _data = null;
    });
    if (account != null && account['mustChangePassword'] != true) _watch();
  }

  void _watch() {
    if (_account?['mustChangePassword'] == true) return;
    _timer?.cancel();
    unawaited(_refresh());
    _timer = Timer.periodic(
      const Duration(seconds: 4),
      (_) => unawaited(_refresh()),
    );
  }

  Future<void> _perform(Future<void> Function() operation) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await operation();
    } on Exception catch (error) {
      if (mounted) {
        setState(
          () => _error = error is ApiFailure
              ? error.message
              : 'Could not connect to Navora. Try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refresh({bool notify = true}) async {
    if (_checking ||
        _account == null ||
        _account?['mustChangePassword'] == true) {
      return;
    }
    _checking = true;
    final view = _view;
    final branch = _branch?['id'];
    final route = switch (_desk) {
      Desk.orders => branch == null ? 'orders' : 'ops/$branch/orders',
      Desk.kitchen => 'ops/$branch/orders?view=kitchen',
      Desk.bookings => branch == null ? 'bookings' : 'ops/$branch/bookings',
      Desk.dispatch => 'ops/$branch/delivery',
      Desk.captain => 'me/deliveries',
      Desk.attendance => 'me/attendance',
      Desk.revenue => 'ops/$branch/order-revenue',
    };
    try {
      final cursor =
          _cursor ?? (await api.get('events/cursor'))['id'] as String;
      final result = await api.get(route);
      final events = rows(
        await api.get(
          'events?after=$cursor${branch == null ? '' : '&branchId=$branch'}',
        ),
      );
      if (!mounted || view != _view) return;
      setState(() {
        _data = result;
        _cursor = events.lastOrNull?['id'] as String? ?? cursor;
      });
      final event = events.where((row) {
        final kind = '${row['kind']}';
        return kind == 'order.changed' ||
            kind == 'booking.changed' ||
            kind.startsWith('delivery.');
      }).lastOrNull;
      if (notify && event != null) {
        final kind = '${event['kind']}';
        final message = kind.startsWith('delivery.')
            ? 'Delivery updated'
            : kind == 'booking.changed'
            ? 'Stay updated'
            : 'Order updated';
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(message)));
      }
    } on ApiFailure catch (error) {
      if (!mounted || view != _view) return;
      if (error.status == 401) {
        await api.forget();
        await _loadAccount();
      } else {
        setState(() => _error = error.message);
      }
    } on Exception {
      if (mounted && view == _view && _data == null) {
        setState(() => _error = 'Could not load updates. Retrying.');
      }
    } finally {
      _checking = false;
      if (mounted && view != _view) unawaited(_refresh(notify: false));
    }
  }

  void _openDesk(Desk desk) {
    setState(() {
      _view++;
      _desk = desk;
      _data = null;
      _error = null;
    });
    unawaited(_refresh(notify: false));
  }

  Future<void> _action(String path, RowData data) => _perform(() async {
    await api.post(path, data);
    await _refresh(notify: false);
  });

  Future<void> _launch(String path) => _perform(() async {
    if (!await launchUrl(
      api.website(path),
      mode: LaunchMode.externalApplication,
    )) {
      throw const ApiFailure(0, 'Could not open the website.');
    }
  });

  Widget _signIn() {
    final temporary = _account?['mustChangePassword'] == true;
    return Form(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            temporary ? 'Change temporary password' : 'Welcome to Navora',
            style: Theme.of(context).textTheme.headlineMedium,
          ),
          const SizedBox(height: 18),
          if (!temporary) ...[
            TextFormField(
              controller: _id,
              decoration: const InputDecoration(labelText: 'Email or staff ID'),
              autocorrect: false,
            ),
            const SizedBox(height: 12),
          ],
          TextFormField(
            controller: _password,
            obscureText: true,
            decoration: InputDecoration(
              labelText: temporary ? 'Temporary password' : 'Password',
            ),
          ),
          if (temporary) ...[
            const SizedBox(height: 12),
            TextFormField(
              controller: _newPassword,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'New password'),
            ),
          ],
          const SizedBox(height: 14),
          FilledButton(
            onPressed: _busy
                ? null
                : () => _perform(() async {
                    final identifier = _id.text.trim();
                    if (temporary) {
                      await api.post('auth/change-password', {
                        'currentPassword': _password.text,
                        'newPassword': _newPassword.text,
                      });
                    } else {
                      await api.post('auth/login', {
                        (identifier.contains('@') ? 'email' : 'username'):
                            identifier,
                        'password': _password.text,
                      });
                    }
                    _password.clear();
                    _newPassword.clear();
                    await _loadAccount();
                  }),
            child: Text(temporary ? 'Save password' : 'Sign in'),
          ),
          if (!temporary)
            TextButton(
              onPressed: _busy ? null : () => _launch(''),
              child: const Text('Browse Navora website'),
            ),
        ],
      ),
    );
  }

  Widget _card(
    String title,
    String detail, [
    List<Widget> actions = const [],
  ]) => Card(
    child: ListTile(
      title: Text(title),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(detail),
          if (actions.isNotEmpty) Wrap(spacing: 8, children: actions),
        ],
      ),
    ),
  );

  String _dishes(RowData row) => rows(row['items'])
      .map((item) {
        final minutes = item['prepMinutes'];
        return '${item['quantity']} × ${item['name']}${minutes == null ? '' : ' · $minutes min'}';
      })
      .join('\n');

  FilledButton _button(String label, VoidCallback action) =>
      FilledButton(onPressed: _busy ? null : action, child: Text(label));

  Future<void> _assign(RowData order, List<RowData> captains) async {
    String? captain;
    String feeText = '';
    final result = await showDialog<RowData>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) {
          final fee = double.tryParse(feeText);
          return AlertDialog(
            title: Text('Assign ${order['reference']}'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Captain'),
                  items: captains
                      .map(
                        (row) => DropdownMenuItem(
                          value: row['id'] as String,
                          child: Text('${row['user']['name']}'),
                        ),
                      )
                      .toList(),
                  onChanged: (value) => setDialogState(() => captain = value),
                ),
                const SizedBox(height: 12),
                TextField(
                  decoration: const InputDecoration(
                    labelText: 'Captain fee (₹)',
                  ),
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  onChanged: (value) => setDialogState(() => feeText = value),
                ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed:
                    captain != null &&
                        fee != null &&
                        fee.isFinite &&
                        fee >= 0 &&
                        fee <= 100000
                    ? () => Navigator.pop(context, {
                        'captainId': captain,
                        'fee': (fee * 100).round(),
                      })
                    : null,
                child: const Text('Assign'),
              ),
            ],
          );
        },
      ),
    );
    if (result == null || !mounted) return;
    await _action(
      'ops/${_branch!['id']}/delivery/${order['id']}/assign',
      result,
    );
  }

  Stream<RowData> _timing(String id) async* {
    while (true) {
      yield await api.get('orders/$id/timing') as RowData;
      await Future<void>.delayed(const Duration(seconds: 4));
    }
  }

  Future<void> _showTiming(RowData order) async {
    final timing = _timing(order['id'] as String);
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Order ${order['reference']}'),
        content: StreamBuilder<RowData>(
          stream: timing,
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return const Text('Timing is temporarily unavailable.');
            }
            final data = snapshot.data;
            if (data == null) return const LinearProgressIndicator();
            final minutes = data['estimateMinutes'];
            return SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    minutes == null
                        ? status(data['status'])
                        : '~$minutes min to ready',
                  ),
                  for (final dish in rows(data['dishes']))
                    Text(
                      '${dish['quantity']} × ${dish['name']} · '
                      '${dish['estimateMinutes'] == null ? '${dish['prepMinutes']} min prep' : '~${dish['estimateMinutes']} min'}',
                    ),
                ],
              ),
            );
          },
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  List<Widget> _content() {
    final data = _data;
    final branch = _branch?['id'];
    if (data == null) return [const LinearProgressIndicator()];
    switch (_desk) {
      case Desk.orders:
      case Desk.kitchen:
        return rows(data).map((row) {
          final orderStatus = row['status'];
          final next = switch (orderStatus) {
            'PLACED' => ('Accept', 'ACCEPTED'),
            'ACCEPTED' => ('Start preparation', 'PREPARING'),
            'PREPARING' => ('Mark ready', 'READY'),
            _ => null,
          };
          return _card(
            '${row['reference']} · ${status(orderStatus)}',
            _dishes(row),
            [
              if (branch == null)
                TextButton(
                  onPressed: () => unawaited(_showTiming(row)),
                  child: const Text('Check live ETA'),
                ),
              if (branch != null && next != null)
                _button(
                  next.$1,
                  () => _action('ops/$branch/orders/${row['id']}/status', {
                    'status': next.$2,
                  }),
                ),
            ],
          );
        }).toList();
      case Desk.bookings:
        return rows(data)
            .map(
              (row) => _card(
                '${row['reference']} · ${status(row['status'])}',
                '${time(row['arrival'])} to ${time(row['departure'])}',
                [
                  if (branch != null &&
                      ['CONFIRMED', 'CHECKED_IN'].contains(row['status']))
                    _button(
                      row['status'] == 'CONFIRMED' ? 'Check in' : 'Check out',
                      () =>
                          _action('ops/$branch/bookings/${row['id']}/status', {
                            'status': row['status'] == 'CONFIRMED'
                                ? 'CHECKED_IN'
                                : 'CHECKED_OUT',
                          }),
                    ),
                ],
              ),
            )
            .toList();
      case Desk.dispatch:
        final captains = rows(
          data['captains'],
        ).where((row) => row['status'] == 'VERIFIED').toList();
        return [
          Text('${captains.length} verified captains'),
          for (final row in rows(data['orders']))
            _card(
              '${row['reference']} · ${status(row['delivery']?['status'] ?? row['status'])}',
              '${row['address'] ?? ''}\n${_dishes(row)}',
              [
                if (row['status'] == 'READY' && captains.isNotEmpty)
                  _button(
                    row['delivery'] == null
                        ? 'Assign captain'
                        : 'Reassign captain',
                    () => unawaited(_assign(row, captains)),
                  ),
              ],
            ),
        ];
      case Desk.captain:
        return [
          Text('Delivery fees earned ${money(data['earnedPaise'])}'),
          for (final job in rows(data['jobs']))
            _card(
              '${job['order']['reference']} · ${status(job['status'])}',
              '${job['order']['branch']['name']}\n'
                  '${job['order']['address'] ?? ''}\n${_dishes(job['order'] as RowData)}\n'
                  'Delivery fee ${money(job['fee'])}',
              [
                if (job['status'] != 'DELIVERED')
                  _button(
                    job['status'] == 'ASSIGNED' ? 'Picked up' : 'Delivered',
                    () => _action('me/deliveries/${job['orderId']}/status', {
                      'status': job['status'] == 'ASSIGNED'
                          ? 'PICKED_UP'
                          : 'DELIVERED',
                    }),
                  ),
              ],
            ),
        ];
      case Desk.attendance:
        final attendance = rows(data);
        final active = attendance
            .where((row) => row['clockOut'] == null)
            .firstOrNull;
        return [
          _button(
            active == null ? 'Clock in' : 'Clock out',
            () => _action('me/attendance/${active?['branchId'] ?? branch}', {
              'clockedIn': active == null,
            }),
          ),
          for (final row in attendance)
            _card(
              '${row['branch']['name']}',
              '${time(row['clockIn'])} · ${row['clockOut'] == null ? 'On shift' : time(row['clockOut'])}',
            ),
        ];
      case Desk.revenue:
        return rows(data)
            .map(
              (row) => _card(
                '${row['order']?['reference'] ?? row['reference']} · ${money(row['total'])}',
                'Platform fee ${money(row['platformFee'])} · Captain fee ${money(row['captainFee'])}',
              ),
            )
            .toList();
    }
  }

  @override
  Widget build(BuildContext context) {
    final account = _account;
    final signedIn = account != null && account['mustChangePassword'] != true;
    final content = _loading
        ? <Widget>[]
        : signedIn
        ? _content()
        : <Widget>[_signIn()];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Navora'),
        actions: [
          if (account != null)
            IconButton(
              tooltip: 'Sign out',
              icon: const Icon(Icons.logout),
              onPressed: _busy
                  ? null
                  : () => _perform(() async {
                      await api.post('auth/logout', {});
                      await api.forget();
                      await _loadAccount();
                    }),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(18),
          children: [
            if (_loading || _busy) const LinearProgressIndicator(),
            if (_error case final error?)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  error,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (signedIn) ...[
              Text(
                'Welcome, ${account['name']}',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              if (_branches.isNotEmpty)
                DropdownButton<String>(
                  isExpanded: true,
                  value: _branch?['id'] as String?,
                  items: _branches
                      .map(
                        (row) => DropdownMenuItem(
                          value: row['id'] as String,
                          child: Text('${row['name']}'),
                        ),
                      )
                      .toList(),
                  onChanged: _busy
                      ? null
                      : (value) {
                          _branch = _branches.firstWhere(
                            (row) => row['id'] == value,
                          );
                          _cursor = null;
                          _openDesk(_desks.first);
                        },
                ),
              Wrap(
                spacing: 8,
                children: _desks
                    .map(
                      (desk) => ChoiceChip(
                        label: Text(desk.label),
                        selected: desk == _desk,
                        onSelected: (_) => _openDesk(desk),
                      ),
                    )
                    .toList(),
              ),
              const SizedBox(height: 12),
            ],
            ...content,
            if (signedIn && content.isEmpty) const Text('No records yet.'),
          ],
        ),
      ),
    );
  }
}
