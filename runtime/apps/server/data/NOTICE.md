# Reference data

- airfields.json.gz contains a filtered public-domain extract of [OurAirports airports.csv and runways.csv](https://ourairports.com/data/). Includes medium and large airports and selected small airports. Open runway ends require coordinates and at least 2,500 ft published length.
- airlines.json.gz is a separate adapted database from [OpenFlights airlines.dat](https://github.com/jpatokal/openflights/blob/master/data/airlines.dat), distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) with individual contents under the [Database Contents License](https://opendatacommons.org/licenses/dbcl/1-0/). The extract keeps active three-letter designators, names and available two-character aliases. See [OpenFlights attribution and limitations](https://openflights.org/data.php).

Run `python scripts/build-airfields.py DIRECTORY` with the three source files in DIRECTORY. Both extracts are for simulation. Coverage and accuracy vary. No user traces, paid provider records or access tokens are bundled.
